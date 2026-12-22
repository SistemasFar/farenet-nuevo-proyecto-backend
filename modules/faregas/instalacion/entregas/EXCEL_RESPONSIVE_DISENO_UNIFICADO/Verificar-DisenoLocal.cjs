const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const workspace=process.env.FAREGAS_FRONT_REPO;
const {chromium}=createRequire(path.join(workspace,'package.json'))('playwright');
const dist=process.env.FAREGAS_RESPONSIVE_DIST;
const evidencia=process.env.FAREGAS_RESPONSIVE_EVIDENCIA;
const prefix='/assets/fg-diseno-unificado-v1/';
const screens=[[320,568],[375,667],[390,844],[414,896],[768,1024],[1024,768],[1366,768],[1920,1080]];
const routes=['inicio','certificados/nuevo','certificados/1/rectificar','dashboard','reportes-financieros',
  'usuarios','auditoria','auditoria/solicitudes','descuentos','configuracion','facturacion','chips','chips?tab=tipos','chips?tab=ventas','configuracion?tab=sedes','configuracion?tab=catalogo','configuracion?tab=tarifas','configuracion?tab=empresas','configuracion?tab=correlativos'];
const permissions=['MENU_INICIO','MENU_DASHBOARD','MENU_USUARIOS','MENU_AUDITORIA','FAREGAS_SOLICITUD_VER',
  'MENU_DESCUENTOS','MENU_CONFIGURACION','MENU_FACTURACION','MENU_CHIPS','MENU_CHIPS_INVENTARIO','MENU_CHIPS_VENTAS',
  'MENU_CHIPS_TIPOS','MENU_CONFIGURACION_SEDES','MENU_CONFIGURACION_CATALOGO','MENU_CONFIGURACION_TARIFAS','MENU_CONFIGURACION_EMPRESAS','CONFIGURACION_SERIES','CONFIGURACION_CORRELATIVOS','MENU_CONFIGURACION_CORRELATIVOS',
  'FAREGAS_CORRELATIVOS_VER','DASHBOARD_EXPORTAR','FAREGAS_FACTURACION_VER','MENU_FACTURACION_SERIES','MENU_FACTURACION_COMPROBANTES','MENU_FACTURACION_CLIENTES'];
const user={username:'responsable.qa',nombreCompleto:'Responsable de pruebas FAREGAS',perfilId:'SISTEMAS',permisos:permissions};
const plantas=[{key:'98',nombre:'SURCO'},{key:'13',nombre:'SURQUILLO'}];
const notification={id:19,evento_clave:'PRUEBA',tipo:'SISTEMA',titulo:'Notificación de prueba',mensaje:'Revisión de lectura en móvil',
  fecha_creacion:'2026-12-16T10:00:00-05:00',leida:false};
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const rel=url.pathname.startsWith(prefix)?decodeURIComponent(url.pathname.slice(prefix.length)):'index.html';
  if(!/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(rel)||rel.split('/').includes('..')){res.writeHead(404).end();return;}
  const file=path.join(dist,rel);
  if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
  res.writeHead(200,{'content-type':MIME[path.extname(file)]||'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
});
(async()=>{
  fs.mkdirSync(evidencia,{recursive:true});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true});
  const rows=[];
  try{
    for(const [width,height] of screens){
      const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<768,isMobile:width<768});
      let read=false, activePlant=plantas[0], requestsRead=0;
      await ctx.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==base)return route.abort();
        const p=url.pathname;
        if(!p.startsWith('/api/')&&!p.startsWith('/socket.io'))return route.continue();
        if(p.startsWith('/socket.io'))return route.fulfill({status:503,body:''});
        if(p.endsWith('/auth/sesion/refrescar')||p.endsWith('/auth/cambiar-planta')){
          if(p.endsWith('/cambiar-planta'))activePlant=plantas[1];
          return route.fulfill({json:{accessToken:'token-local',user,plantaSeleccionada:activePlant,plantas}});
        }
        if(p.endsWith('/notificaciones/leer-todas')||/\/notificaciones\/\d+\/leer$/.test(p)){
          read=true;requestsRead++;return route.fulfill({json:{ok:true}});
        }
        if(p.endsWith('/notificaciones/sin-leer'))return route.fulfill({json:{ok:true,count:read?0:1}});
        if(p.endsWith('/notificaciones'))return route.fulfill({json:{ok:true,data:[{...notification,leida:read}]}});
        if(/\/certificados\/(?:borradores\/)?1$/.test(p))return route.fulfill({json:{success:true,data:{id:1,estado:'EMITIDO',numeroCertificado:'DG-41-QA',tipo:{clave:'GLP_ANUAL'},servicio:{codigo:'QA',nombre:'GLP de prueba',tipoFlujo:'CERTIFICACION'},vehiculo:{placa:'QA1234'},cliente:{},propietario:{},pasoActual:'VERIFICACION_EMISION'}}});
        if(p.endsWith('/rectificacion/contexto'))return route.fulfill({json:{success:true,data:{
          certificado:{id:1,numeroCertificado:'DG-41-QA',tipoNombre:'GLP',estado:'EMITIDO',plantaNombre:activePlant.nombre,empresaNombre:'FAREGAS'},
          comprobanteAsociado:null,snapshotTecnico:{},datosActuales:{},camposRectificables:[],permiteRectificar:false,
          motivosBloqueo:['Datos de demostración'],rectificacionActiva:null,versiones:[],gestionExterna:{aplicaLocalmente:false,nota:''}
        }}});
        if(p.endsWith('/dashboard/ventas-emitidas'))return route.fulfill({json:{ok:true,data:{
          totales:{bruto:260,descuentos:10,ajustes:0,reducciones:10,neto:250,comprobantes:3,certificados:2,cortesias:0,cobrado:250,saldo:0},
          sedes:[{sede:'SURCO',bruto:180,descuentos:0,ajustes:0,neto:180},{sede:'SURQUILLO',bruto:80,descuentos:10,ajustes:0,neto:70}],
          usuarios:[{usuario:'operador.qa',comprobantes:2,certificados:2,duplicados:0,productos:0,neto:180},{usuario:'supervisor.qa',comprobantes:1,certificados:0,duplicados:0,productos:1,neto:70}],
          tipos:[{id:'certificados',tipo:'Certificados',cantidad:2,neto:180,participacion:72},{id:'chips',tipo:'Chips',cantidad:1,neto:70,participacion:28}],
          emisores:['operador.qa','supervisor.qa'],metadatos:{empresas:['FAREGAS'],sedes:['SURCO','SURQUILLO']}
        }}});
        if(p.endsWith('/health'))return route.fulfill({json:{status:'ok'}});
        if(/\/usuarios(?:$|\/(?:perfiles|permisos|plantas)$)/.test(p))return route.fulfill({json:[]});
        if(p.endsWith('/usuarios/maestros/persona'))return route.fulfill({json:{tiposDocumentos:[],paises:[]}});
        if(p.endsWith('/duplicados/historial'))return route.fulfill({json:{ok:true,data:{items:[],paginacion:{pagina:1,total:0,totalPaginas:1}}}});
        if(p.endsWith('/duplicados/historial'))return route.fulfill({json:{ok:true,data:{items:[],paginacion:{pagina:1,total:0,totalPaginas:1}}}});
        if(p.endsWith('/config/servicios'))return route.fulfill({json:{servicios:[]}});
        if(p.endsWith('/chips/catalogo-fiscales'))return route.fulfill({json:{chips:[]}});
        if(p.endsWith('/tarifas'))return route.fulfill({json:{success:true,catalogo:{sede:activePlant,categorias:[]}}});
        return route.fulfill({json:{success:true,ok:true,data:[],items:[],registros:[],ventas:[],total:0,totalPages:1,page:1,
          pagination:{total:0,totalPages:1,page:1},paginacion:{total:0,totalPages:1,page:1}}});
      });
      const page=await ctx.newPage();
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message)); page.on('console',msg=>{ if(msg.text().startsWith('Error no controlado al renderizar')) errors.push(msg.text().split(String.fromCharCode(10))[0]); });
      await page.goto(base+'/login');
      await page.locator('input').first().waitFor({timeout:12000});
      const login=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1); const estilosLogin=await page.locator('input').first().evaluate(e=>{const c=getComputedStyle(e);return [c.fontFamily,c.fontSize,c.lineHeight,c.fontWeight]});
      if(width===320||width===1920)await page.screenshot({path:path.join(evidencia,'login-'+width+'.png')});
      await page.evaluate(({user,plantas})=>{
        sessionStorage.setItem('faregasAccessToken','token-local');
        sessionStorage.setItem('faregasUser',JSON.stringify(user));
        sessionStorage.setItem('faregasPlanta',JSON.stringify(plantas[0]));
        sessionStorage.setItem('faregasPlantasDisponibles',JSON.stringify(plantas));
      },{user,plantas});
      await page.goto(base+'/faregas/inicio');
      const campana=page.getByRole('button',{name:/^Notificaciones/});
      await campana.waitFor({state:'visible',timeout:15000});
      await campana.click();
      await page.getByText('Notificación de prueba',{exact:true}).waitFor({timeout:12000});
      const panel=await page.locator('.faregas-header-popover').last().boundingBox();
      assert(panel&&panel.x>=0&&panel.x+panel.width<=width+1&&panel.y+panel.height<=height+1,'Notificaciones fuera de pantalla '+width);
      await page.screenshot({path:path.join(evidencia,'notificaciones-'+width+'x'+height+'.png')});
      const leer=page.getByRole('button',{name:/marcar.*leídas|leer todas/i}).first();
      if(await leer.isVisible())await leer.click();else await page.getByText('Notificación de prueba',{exact:true}).click();
      await page.waitForFunction(()=>!document.querySelector('button[aria-label*="sin leer"]'),{},{timeout:8000});
      assert(requestsRead>0);
      const menu=page.getByRole('button',{name:'Abrir menú',exact:true});
      await menu.click();
      if(width<768){
        await page.getByRole('button',{name:'Cerrar menú',exact:true}).first().waitFor({state:'visible'});
        if(width===320||width===412)await page.screenshot({path:path.join(evidencia,'menu-'+width+'.png')});
        await page.keyboard.press('Escape');
        const cerrar=page.getByRole('button',{name:'Cerrar menú',exact:true}).first();
        if(await cerrar.isVisible())await cerrar.click({force:true});
      }
      await page.getByRole('button',{name:/^Usuario:/}).click();
      await page.getByLabel('Sede Operativa').selectOption('13');
      await page.locator('header').getByText('SURQUILLO',{exact:false}).first().waitFor({timeout:8000});
      const layout=[];
      for(const ruta of routes){
        try {
        await page.goto(base+'/faregas/'+ruta);
        await campana.waitFor({state:'visible',timeout:12000});
        if(width===320&&ruta==='inicio'){
          await page.getByRole('button',{name:/nuevo duplicado/i}).click({timeout:5000});
          const modal=page.getByRole('dialog',{name:'Duplicado de certificado'});
          await modal.waitFor({timeout:5000});
          await page.screenshot({path:path.join(evidencia,'duplicado-320.png')});
          await modal.getByRole('button',{name:'Cerrar',exact:true}).click();
          await modal.waitFor({state:'hidden'});
        }
        const main=page.locator('#contenido-faregas');
        await main.waitFor({timeout:3000});
        await page.getByText('Cargando módulo…',{exact:true}).waitFor({state:'hidden',timeout:10000});
        if(ruta==='dashboard')await page.locator('svg[aria-label="Composición de ventas"]').waitFor({timeout:5000});
        const medida=await page.evaluate(()=>{ const marco=document.querySelector("#contenido-faregas"); const e=marco || document.body; return ({ marco:!!marco,
          viewport:innerWidth, documento:document.documentElement.scrollWidth, contenido:e.scrollWidth, ancho:e.clientWidth,
          vista:e.innerText.trim().slice(0,90)
        }); });
        const tipos=await page.locator('#contenido-faregas').evaluate(main=>{
          const medidas=(n)=>{
            const c=getComputedStyle(n);
            return {fuente:c.fontFamily,tamano:c.fontSize,peso:c.fontWeight,linea:c.lineHeight,borde:c.borderTopColor,radio:c.borderTopLeftRadius,altura:n.getBoundingClientRect().height,padding:c.padding, fondo:c.backgroundColor, ancho:n.getBoundingClientRect().width};
          };
          const selectores={cuadro:'div.bg-white.border.rounded-xl, section.bg-white.border.rounded-xl, form.bg-white.border.rounded-xl',titulo:'h1, .faregas-titulo',subtitulo:'h1 + p, h2.faregas-titulo + p',
            tabla:'table',encabezado:'table thead th',registro:'table tbody td',campo:'input:not([type=hidden], [type=checkbox], [type=radio])',
            selector:'select',boton:'button',etiqueta:'label > span:first-child'};
          return {estilos:Object.fromEntries(Object.entries(selectores).map(([k,s])=>[k,[...main.querySelectorAll(s)].slice(0,8).map(medidas)])),
            corte:[...main.querySelectorAll('button,input,select, section, nav')].filter(n=>n.getBoundingClientRect().right>main.getBoundingClientRect().right+2&&!n.closest('.overflow-x-auto')&&n.getBoundingClientRect().width).slice(0,6).map(n=>[n.tagName,n.className,(n.textContent||n.placeholder||'').slice(0,75)])};
        });
        layout.push({ruta,...medida,...tipos});
        if(width===320||width===768||width===1920||width===1366){
          await page.screenshot({path:path.join(evidencia,ruta.replace(/[^a-z0-9-]/gi,'-')+'-'+width+'.png')});
        }
        } catch (e) { layout.push({ruta,error:e.message.split(String.fromCharCode(10))[0],pagina:page.url(),excepcion:errors.at(-1)}); }
      }
      rows.push({width,height,login,estilosLogin,notificacion:true,lectura:true,cambioSede:true,layout,errors});
      fs.writeFileSync(path.join(evidencia,'RESULTADOS_RESPONSIVE.json'),JSON.stringify(rows,null,2));
      await ctx.close();
    }
    const observadas=rows.flatMap(r=>r.layout.filter(v=>v.documento>r.width+1||v.contenido>v.ancho+2).map(v=>({width:r.width,...v})));
    console.log(JSON.stringify({resoluciones:rows.length,rutas:rows.reduce((n,r)=>n+r.layout.length,0),observadas,
      errores:rows.flatMap(r=>r.errors).filter((v,i,a)=>a.indexOf(v)===i)},null,2));
  }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});

