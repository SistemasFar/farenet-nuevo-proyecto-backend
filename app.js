require('./config/env-loader');
const { validateEnvironment } = require('./config/environment-validator');
validateEnvironment();

const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');
const pool = require('./config/database');
const swaggerUi = require('swagger-ui-express');
const swaggerJsDoc = require('swagger-jsdoc');
const jwt = require('jsonwebtoken');

const isAuthDisabled = process.env.AUTH_DISABLED === 'true';
const isProduction = process.env.NODE_ENV === 'production';

if (isAuthDisabled) {
    if (isProduction) {
        console.error("FATAL ERROR: No se puede arrancar el servidor en producción con AUTH_DISABLED=true.");
        console.error("Esta configuración compromete la seguridad del sistema y está bloqueada.");
        process.exit(1);
    } else {
        console.warn("⚠️ [ADVERTENCIA] AUTH_DISABLED está activo. La autenticación humana está apagada. SOLO PARA DESARROLLO.");
    }
}

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';

// Configuración de red
app.set('case sensitive routing', false);
app.set('strict routing', false);

// CORS
const corsOptions = {
    origin: ['http://localhost:5173', 'http://localhost:5174', 'http://192.168.14.60:5173', 'http://192.168.14.60:5174'],
    credentials: true,
    optionsSuccessStatus: 200
};

app.use('/api/faregas', (_req, res, next) => {
    res.set({
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow'
    });
    next();
});
app.use(cors(corsOptions));
app.use(express.json({ limit: '2mb' }));

// Liveness only. ALB may call this while PostgreSQL is not provisioned.
app.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store').status(200).json({
        status: 'online',
        empresa: 'FAREGAS S.A.C.',
        database: pool.faregasDbEnabled ? 'not_checked' : 'disabled'
    });
});

// An explicit readiness probe checks connectivity without modifying data.
app.get('/api/ready', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!pool.faregasDbEnabled) {
        return res.status(503).json({ status: 'not_ready', database: 'disabled' });
    }

    try {
        await pool.query({ text: 'SELECT 1', query_timeout: 3000 });
        return res.status(200).json({ status: 'ready', database: 'reachable' });
    } catch (error) {
        const database = error.code === 'FAREGAS_DB_NOT_CONFIGURED' ? 'not_configured' : 'unavailable';
        return res.status(503).json({ status: 'not_ready', database });
    }
});

// Keep operational APIs disabled during infrastructure preflight.
app.use('/api', (_req, res, next) => {
    if (pool.faregasDbEnabled) return next();
    return res.set('Cache-Control', 'no-store').status(503).json({
        status: 'not_ready',
        code: 'FAREGAS_DB_DISABLED'
    });
});

// Swagger
const { getSwaggerOptions } = require('./config/swagger-config');
const swaggerOptions = getSwaggerOptions(PORT);
swaggerOptions.definition.info.title = 'FAREGAS API';
swaggerOptions.definition.info.description = 'Backend independiente FAREGAS S.A.C.';
const swaggerDocs = swaggerJsDoc(swaggerOptions);

app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(swaggerDocs)
);

// ==========================
// RUTAS API FAREGAS
// ==========================

// Maestros (sedes, series, etc. consumidas por el asistente y módulos)
const maestrosRoutes = require('./routes/maestros.routes');
app.use('/api/maestros', maestrosRoutes);

// Consultas externas (clientes / RUC / DNI)
const externosRoutes = require('./routes/externos.routes');
app.use('/api/externos', externosRoutes);

// Módulo operativo y transaccional FAREGAS
const faregasRoutes = require('./modules/faregas/routes/faregas.routes');
app.use('/api/faregas', faregasRoutes);

// Autenticación de operadores y cajeros FAREGAS
const faregasAuthRoutes = require('./modules/faregas/routes/faregas-auth.routes');
app.use('/api/faregas/auth', faregasAuthRoutes);

// Autenticación unificada de entrada
const globalAuthRoutes = require('./global-auth/global-auth.routes');
app.use('/api/global-auth', globalAuthRoutes);

// ==========================
// 404 PARA APIS INEXISTENTES
// ==========================
app.use('/api', (req, res) => {
    res.status(404).json({
        error: 'Endpoint de API no encontrado',
        path: req.originalUrl
    });
});

// ==============================================================================
// SERVICIO DE FRONTEND COMPILADO (REACT SPA)
// ==============================================================================
const FRONTEND_DIR = process.env.FRONTEND_DIR || (
    fs.existsSync('C:\\FAREGAS\\FRONTEND')
        ? 'C:\\FAREGAS\\FRONTEND'
        : path.resolve(__dirname, '../farenetFrontend/dist')
);

if (fs.existsSync(FRONTEND_DIR)) {
    const indexPath = path.join(FRONTEND_DIR, 'index.html');

    // 1. Servir recursos estáticos reales (assets, img, favicon, etc.)
    app.use(express.static(FRONTEND_DIR, {
        maxAge: '1d',
        index: false,
        setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html')) {
                res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            }
        }
    }));

    // 2. Ruta raíz explícita GET / y HEAD /
    app.get('/', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.sendFile(indexPath);
    });

    // 3. Fallback SPA para navegación React Router (F5 y rutas profundas)
    // Acepta únicamente solicitudes GET/HEAD de navegación HTML;
    // nunca intercepta /api, /socket.io, /api-docs ni responde HTML ante recursos estáticos inexistentes.
    app.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            return next();
        }

        if (
            req.path.startsWith('/api') ||
            req.path.startsWith('/socket.io') ||
            req.path.startsWith('/api-docs')
        ) {
            return next();
        }

        // Si tiene extensión de archivo (ej. .js, .css, .png, .ico), es un recurso estático inexistente -> 404
        if (path.extname(req.path)) {
            return res.status(404).type('txt').send('Recurso no encontrado');
        }

        // Solo responder con index.html si el cliente solicita o acepta HTML
        if (!req.accepts('html')) {
            return next();
        }

        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.sendFile(indexPath);
    });

    console.log(`📦 [FAREGAS FRONTEND] Conectado a: ${FRONTEND_DIR}`);
} else {
    console.warn(`⚠️ [FAREGAS FRONTEND] Directorio no encontrado en: ${FRONTEND_DIR}. Solo APIs activas.`);
}

// ==========================
// WEBSOCKETS (FAREGAS)
// ==========================
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: ['http://localhost:5173', 'http://localhost:5174', 'http://192.168.14.60:5173', 'http://192.168.14.60:5174'],
        credentials: true,
        methods: ["GET", "POST"]
    }
});

const { obtenerAlcanceSocketFaregas, salaNotificacionesFaregas } =
    require('./modules/faregas/services/faregas-socket-session.service');

io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace(/^Bearer /i, '');
    const rechazar = (message) => next(Object.assign(new Error(message), {
        data: { codigo: 'SOCKET_NO_AUTORIZADO' }
    }));
    if (!pool.faregasDbEnabled) return rechazar('FAREGAS no está disponible para operación');
    if (typeof token !== 'string' || !token) return rechazar('Token de autenticación requerido');

    try {
        const candidato = jwt.decode(token);
        if (candidato && typeof candidato === 'object' && Object.hasOwn(candidato, 'faregas_flow')) {
            const decoded = jwt.verify(token, process.env.JWT_SECRET_FAREGAS, { algorithms: ['HS256'] });
            const alcance = await obtenerAlcanceSocketFaregas(pool, decoded);
            if (!alcance) return rechazar('Sesión FAREGAS inválida o expirada');
            socket.data.faregas = { token: decoded, alcance };
            return next();
        } else {
            return rechazar('Sesión no autorizada para el entorno FAREGAS');
        }
    } catch {
        return rechazar('Token inválido o expirado');
    }
});

io.on('connection', (socket) => {
    const alcance = socket.data.faregas?.alcance;
    if (alcance) {
        socket.join(salaNotificacionesFaregas(alcance));
        const timer = setTimeout(() => socket.disconnect(true), alcance.expiraEn - Date.now());
        socket.once('disconnect', () => clearTimeout(timer));
    }
});

// Inyectar la instancia de Socket.IO en el servicio de notificaciones FAREGAS
const notificacionesService = require('./modules/faregas/services/faregas-notificaciones.service');
notificacionesService.setSocketIO(io);

// ==========================
// START SERVER
// ==========================

server.listen(PORT, HOST, () => {
    if (pool.faregasDbEnabled) {
        const { startCronJobs } = require('./cron_jobs');
        startCronJobs();
        // Alertas internas de stock: no dependen del cron general ni de NubeFact.
        require('./modules/faregas/services/faregas-correlativos-alertas.service').iniciar();
    } else {
        console.log('[FAREGAS] Prevalidación HTTP. PostgreSQL y tareas automáticas deshabilitados.');
    }
    console.log('================================================================');
    console.log(`🚀 SERVIDOR FAREGAS CORRIENDO EN: http://${HOST}:${PORT}`);
    console.log(`🏢 SISTEMA: FAREGAS S.A.C.`);
    console.log(`🗄️ BD AMBIENTE: ${process.env.APP_DATABASE_ENVIRONMENT || 'NO DEFINIDO'}`);
    console.log(`📄 NUBEFACT AMBIENTE: ${process.env.NUBEFACT_ENVIRONMENT || 'NO DEFINIDO'}`);
    console.log(`🌐 FRONTEND DIR: ${fs.existsSync(FRONTEND_DIR) ? FRONTEND_DIR : 'NO DISPONIBLE (solo API)'}`);
    console.log('🌐 CORS CONFIGURADO PARA VITE 5173 Y 5174');
    console.log(`📚 SWAGGER: http://${HOST}:${PORT}/api-docs`);
    console.log('================================================================');
});

module.exports = { app, server, io };
