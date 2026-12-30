/**
 * Catálogo de permisos sensibles de FAREGAS.
 *
 * "Sensible" es sólo una etiqueta visual para resaltar permisos de alto impacto.
 * La autorización para concederlos o revocarlos se decide con el permiso que ya
 * controla la administración de perfiles: MENU_USUARIOS. No existe una segunda
 * autorización administrativa ni se decide por el nombre del perfil receptor.
 */

const FAREGAS_PERMISO_ADMINISTRAR_PERFILES = 'MENU_USUARIOS';

const PERMISOS_SENSIBLES = Object.freeze([
    'FAREGAS_SOLICITUD_APROBAR',
    'FAREGAS_SOLICITUD_AUTOAPROBAR',
    'FAREGAS_SOLICITUD_AUTOEJECUTAR',
    'FAREGAS_SOLICITUD_RECHAZAR',
    'FAREGAS_SOLICITUD_ADMINISTRAR',
    'FAREGAS_ACCESO_GLOBAL_SEDES',
    'FAREGAS_CERTIFICADO_ANULAR_EJECUTAR',
    'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR',
    'FAREGAS_NOTA_CREDITO',
    'FAREGAS_NOTA_CREDITO_APROBAR',
    'FAREGAS_NOTA_CREDITO_AUTOAPROBAR',
    'FAREGAS_CONFIRMAR_DEVOLUCION',
    'FAREGAS_ANULAR_COMPROBANTE',
    'FAREGAS_CORRELATIVOS_AJUSTAR',
    'FAREGAS_CORRELATIVOS_COMPENSAR',
    'FAREGAS_CORRELATIVOS_CERRAR',
    'FAREGAS_CORRELATIVOS_ACTIVAR',
    'FAREGAS_CORRELATIVOS_CONFIGURAR',
    // Rectificación de rangos mal registrados (migración 022): ningún perfil la recibe automáticamente.
    'FAREGAS_CORRELATIVOS_RECTIFICAR',
    // Ciclos de numeración y hojas para venta (migración 023): tampoco se asignan solos.
    'FAREGAS_CORRELATIVOS_REINICIAR',
    'FAREGAS_HOJAS_ADMINISTRAR',
    // Certificación por esquela (migración 019): ningún perfil los recibe automáticamente.
    'FAREGAS_ESQUELA_REGISTRAR',
    'FAREGAS_ESQUELA_EMITIR',
    'FAREGAS_ESQUELA_DOCUMENTOS',
    'FAREGAS_ESQUELA_HISTORIAL',
    // Almacén central (migración 020): seis permisos separados que tampoco se asignan solos.
    'FAREGAS_CHIPS_CENTRAL_VER',
    'FAREGAS_CHIPS_CENTRAL_RECIBIR',
    'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR',
    'FAREGAS_CORRELATIVOS_CENTRAL_VER',
    'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR',
    'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR'
]);

const PERMISOS_SENSIBLES_SET = new Set(PERMISOS_SENSIBLES);

/**
 * Permiso obsoleto de la implementación anterior. Si alguna instalación ya lo
 * tiene registrado o asignado, se ignora en el editor y no se elimina de la
 * base de datos automáticamente.
 */
const PERMISOS_OBSOLETOS = Object.freeze([
    'MENU_FACTURACION_PREPARACION',
    'FAREGAS_PERMISOS_SENSIBLES_ADMINISTRAR'
]);

const PERMISOS_OBSOLETOS_SET = new Set(PERMISOS_OBSOLETOS);

const PERMISOS_SUBMODULOS_DASHBOARD = Object.freeze([
    'DASHBOARD_GLOBAL',
    'DASHBOARD_EXPORTAR',
    'DASHBOARD_SEDE'
]);

/**
 * Permisos FAREGAS que el editor de perfiles puede administrar. Se mantiene
 * junto al catálogo sensible para que el backend valide exactamente las mismas
 * claves que luego persiste en `fg_perfil_permiso`.
 */
const PERMISOS_FAREGAS_GESTIONABLES = Object.freeze([
    // Los respaldos pueden clasificar estos menús como FAREGAS en lugar de MENU.
    'MENU_AUDITORIA',
    'MENU_CHIPS',
    'MENU_CHIPS_INVENTARIO',
    'MENU_CHIPS_TIPOS',
    'MENU_CHIPS_VENTAS',
    'MENU_CONFIGURACION',
    'MENU_CONFIGURACION_CATALOGO',
    'MENU_CONFIGURACION_CORRELATIVOS',
    'MENU_CONFIGURACION_EMPRESAS',
    'MENU_CONFIGURACION_SEDES',
    'MENU_CONFIGURACION_TARIFAS',
    'MENU_DASHBOARD',
    'MENU_DESCUENTOS',
    'MENU_FACTURACION',
    'MENU_FACTURACION_CLIENTES',
    'MENU_FACTURACION_COMPROBANTES',
    'MENU_FACTURACION_SERIES',
    'MENU_INICIO',
    'MENU_USUARIOS',
    'FAREGAS_SOLICITUD_CREAR',
    'FAREGAS_SOLICITUD_VER',
    'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR',
    ...PERMISOS_SUBMODULOS_DASHBOARD,
    ...PERMISOS_SENSIBLES
]);

module.exports = {
    FAREGAS_PERMISO_ADMINISTRAR_PERFILES,
    PERMISOS_SENSIBLES,
    PERMISOS_SENSIBLES_SET,
    PERMISOS_OBSOLETOS,
    PERMISOS_OBSOLETOS_SET,
    PERMISOS_SUBMODULOS_DASHBOARD,
    PERMISOS_FAREGAS_GESTIONABLES
};
