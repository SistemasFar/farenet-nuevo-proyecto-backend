[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[0-9a-fA-F]{64}$')]
    [string]$Sha256Arranque,
    [switch]$Aplicar,
    [switch]$AutorizarReinicioFaregas
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$backend = 'C:/FAREGAS/BACKEND'
$frontend = 'C:/FAREGAS/FRONTEND'
$install = 'C:/FAREGAS/INSTALL'
$backupRoot = 'C:/FAREGAS/BACKUP'
$api = 'http://127.0.0.1:3001'
$idOriginal = '9cc8961e08584db88c0abd627d76a3df'
$backupBack = Join-Path $install "CAJA015_NODE_$idOriginal"
$backupFront = Join-Path $backupRoot 'FRONTEND_CAJA015_20261202_212214'
$launcher = Join-Path $install 'iniciar-faregas.ps1'
$manifest = @'
{"backend":[{"ruta":"modules/faregas/controllers/faregas-pagos.controller.js","paquete":"backend/modules/faregas/controllers/faregas-pagos.controller.js","base":"5E2E8D6832C5A6DA6835C4C76AB349063F7DCC321A641E92B3DC263261031104","sha256":"640C55F2472575FCA1DA50CB44EA12FC37A63F24B4B7E4750E2AB1FD1E2B3766","origenBase":"FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"},{"ruta":"modules/faregas/routes/faregas-certificados.routes.js","paquete":"backend/modules/faregas/routes/faregas-certificados.routes.js","base":"DE64D84116CFBB58310EC7BFA072DAB37DBD92AE802825AFB9D1E6BF4CA0FDE6","sha256":"DA61B91C433927498E0636BD4F9FADE5565CE8A7256B8D4D346582B10F5FF0D1","origenBase":"faregas-backend-deploy.zip"},{"ruta":"modules/faregas/routes/faregas-pagos.routes.js","paquete":"backend/modules/faregas/routes/faregas-pagos.routes.js","base":"EEA8B02A1282FCB67B3ACD6DD21554CF7E5620D827A97EFC51ADCCFE74F5D2A7","sha256":"7B1369B6D15169CD7C2950DDD0A8DB88FCD7E6F8FDBA546EFD0D983B72DADC05","origenBase":"faregas-backend-deploy.zip"},{"ruta":"modules/faregas/services/faregas-auth.service.js","paquete":"backend/modules/faregas/services/faregas-auth.service.js","base":"2C1C373C6F04B3571FB917565A454A5C931AE5F16F4CD3DA0187B15669E98719","sha256":"F27EF6E8382615E6F9A2011E7E5717C36FC8F61036512B7106C835AA7F51A986","origenBase":"faregas-backend-deploy.zip"},{"ruta":"modules/faregas/services/faregas-caja-resumen.service.js","paquete":"backend/modules/faregas/services/faregas-caja-resumen.service.js","base":"","sha256":"A20DDA2687C5448B515AF9387EAD991BB481AB9A0781898F8EEDAC4738A066C8","origenBase":"nuevo"},{"ruta":"modules/faregas/services/faregas-caja.service.js","paquete":"backend/modules/faregas/services/faregas-caja.service.js","base":"","sha256":"730E597F1FD19837D79BE6DAAEA135BB381F191238FE07582D1FC7B7C257036B","origenBase":"nuevo"},{"ruta":"modules/faregas/services/faregas-dashboard.service.js","paquete":"backend/modules/faregas/services/faregas-dashboard.service.js","base":"89112FED88E8658A5A7EED2472CD2462E3ED25952CC2F0C72CD5CFCD11D95E57","sha256":"3BAA24EEC64F4983A6CB51C2A42AF0BAE3DF1EA16A6A26661C17A08FB3F0E19D","origenBase":"FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"},{"ruta":"modules/faregas/services/faregas-duplicados.service.js","paquete":"backend/modules/faregas/services/faregas-duplicados.service.js","base":"7EDAEC65160B417A231A924C585AEE43FA46C2CE384267E2CC8EB010CBF97763","sha256":"0228B7AE9282B29A55DC15732A68BD603C3FAF6E55F8D8C1CF2372C4CE0AC8B0","origenBase":"FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"},{"ruta":"modules/faregas/services/faregas-pagos.service.js","paquete":"backend/modules/faregas/services/faregas-pagos.service.js","base":"28B7ECDBDEC757C54F6D9EFE6050D6DE91F4FA0B88C689E8ECC065E66F9E4D6F","sha256":"ED59171794B41CE49D7472CD6628B1E23A0EB3669A26314E6990454880F66568","origenBase":"FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"},{"ruta":"modules/faregas/services/faregas-permisos-sensibles.constants.js","paquete":"backend/modules/faregas/services/faregas-permisos-sensibles.constants.js","base":"2FABD9F98CC04811397D31ACBDFED5F0D0224FA27B5861BF49DB2C85C9B9AB74","sha256":"EB9C3D8A6C50272D62D1BAE30E3BE80683E04584AAD0F9DBB7FE567512A0EBB9","origenBase":"FAREGAS_BACKEND_SERIES_PERMISOS_INCREMENTAL.zip"},{"ruta":"modules/faregas/services/faregas-reporte-financiero.service.js","paquete":"backend/modules/faregas/services/faregas-reporte-financiero.service.js","base":"786E68257074BAFF9268B109381711C71CCF6A601DC894C94306A29EBA487197","sha256":"A200D20C6C1D8B9861E67A212DD540F9342D4237764EA3A4CECE21B9D9D0EBC4","origenBase":"FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"},{"ruta":"modules/faregas/services/faregas-venta-directa-canonica.service.js","paquete":"backend/modules/faregas/services/faregas-venta-directa-canonica.service.js","base":"AD316D79827CC96AF83817058321EDFF88C867E32DDC74C1DAC291F80A7430B4","sha256":"1AEAB25AEEB960697E2A88F3EBADFF5A405A1E5BF8DAF72A5D52DB763F03F3C4","origenBase":"FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"}],"frontend":[{"ruta":"assets/arrow-left-CMrXe4o8.js","paquete":"frontend/assets/arrow-left-CMrXe4o8.js","sha256":"4F8B87086AD15ACCF8054BC2B372B8313FEB9BB5B8705F1717B4C882D4ACF862"},{"ruta":"assets/AuditoriaView-Dbi0Dip5.js","paquete":"frontend/assets/AuditoriaView-Dbi0Dip5.js","sha256":"77A30F0FB6DBF7AE29DC22575435222BBD236B8409D21421D0E3DC35667C0FED"},{"ruta":"assets/ban-CwF4nHlz.js","paquete":"frontend/assets/ban-CwF4nHlz.js","sha256":"97841229B2986DB5F7A64E40CB684C17B8007CACB9D8421B7A9DF33C820DC35F"},{"ruta":"assets/building-2-D__-fZsC.js","paquete":"frontend/assets/building-2-D__-fZsC.js","sha256":"2F7BE1FC3DA90BBF2B5DBBDE7E38D92E40FFC1427410CFF6EDBF51A30365DECB"},{"ruta":"assets/chevron-down-M1gbU46R.js","paquete":"frontend/assets/chevron-down-M1gbU46R.js","sha256":"D79794B77C684A1AAEE22706812BDEAFAB200639B835E7E715282DCB3245F1A3"},{"ruta":"assets/ChipsView-BxUW7SXu.js","paquete":"frontend/assets/ChipsView-BxUW7SXu.js","sha256":"E76E9219DFB2C08EC621CD9700BCB09F922BA496641B85E3CCEF016757F5D41E"},{"ruta":"assets/circle-play-BgVUw5vm.js","paquete":"frontend/assets/circle-play-BgVUw5vm.js","sha256":"98B2E214DC89D37E5219C60EF2286F8869F31F688BB34E359911DDE9B754DEE0"},{"ruta":"assets/copy-DJGLj_K9.js","paquete":"frontend/assets/copy-DJGLj_K9.js","sha256":"6EA112103DABF20A214C62FC263D4E9463818196F2959442BD55F845920F1EC0"},{"ruta":"assets/DescuentosView-qONcfad9.js","paquete":"frontend/assets/DescuentosView-qONcfad9.js","sha256":"B05008E8622FAFA0C960785F42A1F3F3025261C055093FD28F260D2EF5B41CCC"},{"ruta":"assets/faregas-chips.api-C5Sdhzlg.js","paquete":"frontend/assets/faregas-chips.api-C5Sdhzlg.js","sha256":"6E36FE247B9295A0143993E2208EA9125964C07AB4518BBF783107DFBE3D6A80"},{"ruta":"assets/faregas-clientes.api-DBzQUjJv.js","paquete":"frontend/assets/faregas-clientes.api-DBzQUjJv.js","sha256":"6CFC77489BCE2D59E711503656293198C0EA46165C44DCB7426C70CF833280FD"},{"ruta":"assets/faregas-comprobante-visor.service-CSfE1Af8.js","paquete":"frontend/assets/faregas-comprobante-visor.service-CSfE1Af8.js","sha256":"113C5E1CFC92691F615AE64B4E62BA35512FD861951DA6E073BB83374C16A02F"},{"ruta":"assets/faregas-dashboard.api-BibQcHHw.js","paquete":"frontend/assets/faregas-dashboard.api-BibQcHHw.js","sha256":"EBB7B6B6E045499F8B1A41688421D3DB3B2BAC4C85358D01F11E2C1253616424"},{"ruta":"assets/faregas-descuentos.api-BVPPy_cv.js","paquete":"frontend/assets/faregas-descuentos.api-BVPPy_cv.js","sha256":"51454EFB7F2A2E60FA7B4A349DD6E375C5D8B263B18C767177FD7AA990C908A6"},{"ruta":"assets/faregas-formatos.api-CQV8JQub.js","paquete":"frontend/assets/faregas-formatos.api-CQV8JQub.js","sha256":"564BE111272F0EC2159E1B8068C026A9A18C6CD118D629B7303B3DA5B1B7048C"},{"ruta":"assets/faregas-pagos.api-D2j7xuVy.js","paquete":"frontend/assets/faregas-pagos.api-D2j7xuVy.js","sha256":"01F209EB05E89163CE95EEBDE324FC6D8DCDFA4E83D5AD1646D55B2D870E47C5"},{"ruta":"assets/faregas-rectificaciones.api-QMVVPh4V.js","paquete":"frontend/assets/faregas-rectificaciones.api-QMVVPh4V.js","sha256":"6D9BE8D6191D38256A4328C0383992B96F25F217C567AD61A643FAC194D40924"},{"ruta":"assets/faregas-series.api-QMWq0Wfu.js","paquete":"frontend/assets/faregas-series.api-QMWq0Wfu.js","sha256":"CC02C87F289077111889E217D12D2A865663C4E5F37227692EB160492B9883F4"},{"ruta":"assets/faregas-solicitudes-operacion.api-q65rdyQV.js","paquete":"frontend/assets/faregas-solicitudes-operacion.api-q65rdyQV.js","sha256":"1C14028819290C95F23D27704FE54BFDBF473E8A234AF3CFE5C9650A843B8B26"},{"ruta":"assets/faregas-usuarios.api-K1BY2KRd.js","paquete":"frontend/assets/faregas-usuarios.api-K1BY2KRd.js","sha256":"EAD993D726D24F2FC35945AA28597F896E3AE0CE39F3BD440047DEA5C3880887"},{"ruta":"assets/faregas_logo-CJ3VMS-e.png","paquete":"frontend/assets/faregas_logo-CJ3VMS-e.png","sha256":"1B12466CC4E921BFA793EE465B2E71AF7A00D0EB3BC94DD5BBEF62098BCC0F33"},{"ruta":"assets/FaregasConfiguracionView-DwS8iCKv.js","paquete":"frontend/assets/FaregasConfiguracionView-DwS8iCKv.js","sha256":"338FB390B83CBD2DA272ABAC1F90372E46860A75CAB22AE918A096A660FB6EA0"},{"ruta":"assets/FaregasDashboardView-D60-ypXt.js","paquete":"frontend/assets/FaregasDashboardView-D60-ypXt.js","sha256":"2F28C4279BBC8B07DFAD1433138E026C637A6FE24DB1C5B319EB7BDB3002BAEC"},{"ruta":"assets/FaregasFacturacionView-DuBlTiac.js","paquete":"frontend/assets/FaregasFacturacionView-DuBlTiac.js","sha256":"6EF87412C3239CA7F5349A85D64B71EF2F00A3D3ED54B5531FA66BF9289A79AD"},{"ruta":"assets/farenet1-DGbpV-KB.webp","paquete":"frontend/assets/farenet1-DGbpV-KB.webp","sha256":"82E0BC73DF974875F9F39237B115236DBD1E8EFDE52F20BFE3EB20B09D8A7B46"},{"ruta":"assets/fecha-fiscal-dia-RDlkumpO.js","paquete":"frontend/assets/fecha-fiscal-dia-RDlkumpO.js","sha256":"D4164B28B3134305C58757F9872959C0AB472B8E6DABBA3852824C5F8FABBDBE"},{"ruta":"assets/file-spreadsheet-jOxxBccU.js","paquete":"frontend/assets/file-spreadsheet-jOxxBccU.js","sha256":"B8EF6CA1D0DD2A08B991445615CE9D77FEAF98FBEE0A3CF51EEFAC16744C8D4A"},{"ruta":"assets/file-text-IE2yKNlC.js","paquete":"frontend/assets/file-text-IE2yKNlC.js","sha256":"0B889C1AB0563EF20DE35E08F4C5495F16B1A3A56C57373AE3FB5AA05FA92A8D"},{"ruta":"assets/FormatoHtmlVariablesEditor-C-bOhuLd.js","paquete":"frontend/assets/FormatoHtmlVariablesEditor-C-bOhuLd.js","sha256":"649325B253DA6EC2650BCB262015076A49B6A8A6A6B621B3D5DE88C390B5371A"},{"ruta":"assets/FormatoHtmlVariablesEditor-LNJ5G4nR.css","paquete":"frontend/assets/FormatoHtmlVariablesEditor-LNJ5G4nR.css","sha256":"4EC314A49B2D274A2D7DED638CC8FE0B7AC193BBFFC991B6C2DE424BD62FE0F4"},{"ruta":"assets/index-DeMoiB5L.css","paquete":"frontend/assets/index-DeMoiB5L.css","sha256":"5A7759885BBA756B90A592ACE4EE75283B705822850CAD8072E76085512476D6"},{"ruta":"assets/index-Duklznp7.js","paquete":"frontend/assets/index-Duklznp7.js","sha256":"A5B56A46D06D1694C75AB8793AD5DC7723204BB7DE63D6BFA9ADE782AFE1FC7B"},{"ruta":"assets/InicioView-Dj5D4G5m.js","paquete":"frontend/assets/InicioView-Dj5D4G5m.js","sha256":"83E2006724EA2F21E3FDD77097F58142CADF573A7C1CF268E5622867679F9CF3"},{"ruta":"assets/jsx-runtime-n5LQ9ujS.js","paquete":"frontend/assets/jsx-runtime-n5LQ9ujS.js","sha256":"AC8CFD5266E89970A24F3186C21A976B69D19A8A9EFA0101B72904FFBA16F39B"},{"ruta":"assets/list-ordered-Bj25w632.js","paquete":"frontend/assets/list-ordered-Bj25w632.js","sha256":"BB375B22A6E4B45959E91193C92966917701B57660FDCED8330D3FA2FD8AC59C"},{"ruta":"assets/NuevoCertificadoView-Ck5fL3aV.js","paquete":"frontend/assets/NuevoCertificadoView-Ck5fL3aV.js","sha256":"E33DB4CB59592EDBF01A3DD6D8C838B7962B55BA1FE9317BDD4B60A0742C64F4"},{"ruta":"assets/Paginacion-BbLd5Fgy.js","paquete":"frontend/assets/Paginacion-BbLd5Fgy.js","sha256":"5924B55F653FFF31C80F3ED25906BE61CA54B1953E60040A9FB7420BE8F3B6CD"},{"ruta":"assets/PagoStep-D232dhzd.js","paquete":"frontend/assets/PagoStep-D232dhzd.js","sha256":"83A788D14FCA9CC0336889D8D7F18D616445BF3A1B05D0050C481956CF9233DD"},{"ruta":"assets/pencil-line-C1DnJi1X.js","paquete":"frontend/assets/pencil-line-C1DnJi1X.js","sha256":"6F9C2319ED8C8237410E2CC4B8D2322519CD7A93DE7531196A544DF25A90BB19"},{"ruta":"assets/power-Bcb3oHRK.js","paquete":"frontend/assets/power-Bcb3oHRK.js","sha256":"FF498FC06CAE779A3A913D3FC794A56AC8DF6CAFCF37AD303FA532505AFD9D15"},{"ruta":"assets/ReportesFinancierosView-CpvXC6Pi.js","paquete":"frontend/assets/ReportesFinancierosView-CpvXC6Pi.js","sha256":"2E831A842502AF5F25CC7DE6A9A8C2AA1C6D53C10C7F845A3171625462D7FDA5"},{"ruta":"assets/rotate-ccw-DAvCkkg0.js","paquete":"frontend/assets/rotate-ccw-DAvCkkg0.js","sha256":"871E460819C8392321AC383C0A84E9BADECD68CF56ECB4825F505BEE2B3AE1A1"},{"ruta":"assets/save-rKB31mJJ.js","paquete":"frontend/assets/save-rKB31mJJ.js","sha256":"30371455DAE639B7CCC36CD5D8358C89FED8970B3C25C17813888E22C26420AA"},{"ruta":"assets/shield-alert-CW3m2wvR.js","paquete":"frontend/assets/shield-alert-CW3m2wvR.js","sha256":"D8AD9EC7F72073ADF288AF5CAFE11B0FD6975A7854452F74B976E38C90A1CA8C"},{"ruta":"assets/shield-check-CHmRIVwV.js","paquete":"frontend/assets/shield-check-CHmRIVwV.js","sha256":"1523098BC6C7DE1677266B4A799A1B413208100C6A9517B026CA0DCACA622D74"},{"ruta":"assets/SolicitudesOperacionView-BccvLS9B.js","paquete":"frontend/assets/SolicitudesOperacionView-BccvLS9B.js","sha256":"D03372CFFB5D0FAA4022293222ACF4C09C4E7BFA9C763FCD791A659C086F7869"},{"ruta":"assets/sparkles-5iqWBkdH.js","paquete":"frontend/assets/sparkles-5iqWBkdH.js","sha256":"AB1D541392937214024E2EBE563ECCC2CE0A05739464F49F3F2DAEEB5F7A2E9D"},{"ruta":"assets/square-pen-CeeFCZJR.js","paquete":"frontend/assets/square-pen-CeeFCZJR.js","sha256":"5D9E448BA98CF88DF1EAD2DBCE94CA524D878D6FA6478DE2CF9C0CA0E915CBBE"},{"ruta":"assets/trash-2-BgRIwKpg.js","paquete":"frontend/assets/trash-2-BgRIwKpg.js","sha256":"97E52434222144FA7BDEFAF30DAE8E5938557ECD5D83F35A70762F52AC572391"},{"ruta":"assets/usuariosValidacion-DGDEQn8M.js","paquete":"frontend/assets/usuariosValidacion-DGDEQn8M.js","sha256":"9D605B446219B48EC005807F03ADE2E0BE9DFFA37A353F42DFFAB683073F225C"},{"ruta":"assets/UsuariosView-DBESOZPi.js","paquete":"frontend/assets/UsuariosView-DBESOZPi.js","sha256":"420120BBC131CCB39C6E2E4A0E5CBE9D0CF9422A9F534E4EF5290F50A25C4659"},{"ruta":"index.html","paquete":"frontend/index.html","sha256":"787D6D07BAF1798C309C37EF4F7D1FC0F9D129D5798337097688885C3A6DDD0E"}],"compatibilidadBackend":[{"ruta":"modules/faregas/middlewares/faregas-auth.middleware.js","sha256":"AEAC0DB95F3D34AE9F3B6086C0E314526FCDA8685ED965901FE262BB9F41E23B","origenBase":"faregas-backend-deploy.zip"},{"ruta":"modules/faregas/middlewares/faregas-permisos.middleware.js","sha256":"D91E55EA1AEA1293FFE58EC88F21AE709FF5BAC47E3289B2C266C2D5C94D9526","origenBase":"faregas-backend-deploy.zip"},{"ruta":"modules/faregas/routes/faregas-dashboard.routes.js","sha256":"55529FA3283B86166A509DBC8425E665D04AFB55E1A510363DE6D6C9030C78DE","origenBase":"faregas-backend-deploy.zip"},{"ruta":"modules/faregas/routes/faregas.routes.js","sha256":"3027E4029A009E11DCD10E38E7BA2E3C1BB6028E20D4454ADCFF7FF2A2CC54C5","origenBase":"faregas-backend-deploy.zip"},{"ruta":"modules/faregas/services/faregas-correlativos-nubefact.service.js","sha256":"3CF626A6D9572196F0C4621976BCD3FF0205E78DFEBA3D9A4E633ED1EE842629","origenBase":"FAREGAS_BACKEND_SERIES_PERMISOS_INCREMENTAL.zip"},{"ruta":"modules/faregas/services/faregas-cuenta-bancaria.service.js","sha256":"23813CD3103ABFBCFDB1647617F5FFA9EFC897AF03D5CE463A92EABAC020194B","origenBase":"FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"},{"ruta":"modules/faregas/services/faregas-nubefact-config.service.js","sha256":"A37BFDC9C5BA6141B9CCB3C1357972AA7A4A04EAE07AF95690AA6BC8300CDC1D","origenBase":"FAREGAS_AWS_INCREMENTAL_NUBEFACT_DESHABILITADO.zip"},{"ruta":"modules/faregas/services/faregas-permisos-sensibles.service.js","sha256":"A2A85FA67B6C09622E3E9A099451AE8E6FB030E018CF4AC3D829F2333D03825D","origenBase":"FAREGAS_BACKEND_SERIES_PERMISOS_INCREMENTAL.zip"},{"ruta":"modules/faregas/services/faregas-resumen-tributario.service.js","sha256":"8F2E695C353C974B2306F866DAE0F665AF0555B28D27D9E0D5452F82FDB88AE3","origenBase":"FAREGAS_BACKEND_SERIES_PERMISOS_INCREMENTAL.zip"},{"ruta":"modules/faregas/services/faregas-usuarios.service.js","sha256":"0460E64EDAB123131864F1A356DFDF8A45019D0723B7FE297824107FF668A861","origenBase":"FAREGAS_BACKEND_SERIES_PERMISOS_INCREMENTAL.zip"}],"compatibilidadFrontend":[{"ruta":"assets/arrow-left-ClN8f0SW.js","sha256":"E313F74511B6E042F4DF7DAA8D38BEC535BF8EEC9AF3E20EAEF2A761210054EB"},{"ruta":"assets/AuditoriaView-GGhmLl8j.js","sha256":"C05F26E7F8DF4805DD910DD215D8E25AF7322DCC7C1109D4091AFD7CD389DB59"},{"ruta":"assets/ban-CHf8bKJU.js","sha256":"3FEEF8670C19E761DDD08E8A8EEBE1FC0C186F2D5B6DC0C43D4B41D47DEBD50D"},{"ruta":"assets/building-2-Mj1Wb46n.js","sha256":"8CD185FA22251B15A27AF935D4E2606B93A2872DFBA308C8E2D35596E8705110"},{"ruta":"assets/chevron-down-c7KudTzS.js","sha256":"DD82C560B2C23C5793470952C1B2F0331675B1203991D8C8B6E48AC9BB11FABA"},{"ruta":"assets/ChipsView-DsLdLAD8.js","sha256":"7545D233BA74BBA6357060CE21691556550712DC1140804AE18C4D5048CEBBF0"},{"ruta":"assets/circle-play-NvXyL41j.js","sha256":"41530F44ED1869D959475896CA6CBD051CD2F09B7A35E2E8BF69D3B50572FA06"},{"ruta":"assets/copy-CA7zENKr.js","sha256":"F7ACE5738394C0A07329DF2733798CFED19307EA253271D53E31D5FE5112EC95"},{"ruta":"assets/DescuentosView-DdlQBZht.js","sha256":"6DFD14867ACB95348BA83CD187C07FFD546D26F222B5451F0F8C98A8C6528F20"},{"ruta":"assets/faregas_logo-CJ3VMS-e.png","sha256":"1B12466CC4E921BFA793EE465B2E71AF7A00D0EB3BC94DD5BBEF62098BCC0F33"},{"ruta":"assets/faregas-chips.api-xLrnxs8x.js","sha256":"D7E3163AAEE4AA0EB8D6605E363DA17807D216E194F0B40402C71A882267BF03"},{"ruta":"assets/faregas-clientes.api-D1eKGk6h.js","sha256":"3982CAA1E00C92508BCC2E173797A5E762586BED016D8B0A530FAA26121504E6"},{"ruta":"assets/faregas-comprobante-visor.service-CtFO9ERO.js","sha256":"8F11E15C934A009F4B6EBB7B455335EB0BD5F94722CEC397B14011FF65E6278B"},{"ruta":"assets/faregas-dashboard.api-ljbkylth.js","sha256":"AB28435ED752DF7636BA9D890FA8BE509AFADDB0C8BE89A7EEE601423BC3A439"},{"ruta":"assets/faregas-descuentos.api-i1q3oIlt.js","sha256":"7BA79174ABA3211F8973F55329916CE240AD8F19AD9E36DDA1139363A801D93C"},{"ruta":"assets/faregas-formatos.api-BA2Vp0qo.js","sha256":"7ABA744F4F15D1D1421E9BD14C713597ADC906C5B84E79B96B14F34284BE4B3C"},{"ruta":"assets/faregas-pagos.api-CjZA2BCp.js","sha256":"8CD8EAF715ABB041497BB34415869D94D38423F4C340A58D4FF0E6A16E23F57B"},{"ruta":"assets/faregas-rectificaciones.api-Cp1Hq-4n.js","sha256":"2EB48081D4FA7556D51763F72B6443B1C0CCB07ACF6AF8DED113BCE86AE4AD2E"},{"ruta":"assets/faregas-series.api-BCE0h72H.js","sha256":"E69675010517F12521F30D9534250DA62919BFB95CD0364D5B6FD18EF57C1232"},{"ruta":"assets/faregas-solicitudes-operacion.api-CISh9V5X.js","sha256":"5714E6464419D49191FD5D4E8CEED53CF3D1A9788FDF02CC9735393DF8F0D081"},{"ruta":"assets/faregas-usuarios.api-D3Cwu3xr.js","sha256":"4398B999F25F9B3289274E1AE4B586407E0DD78909861F8C81C23A77E877F9E4"},{"ruta":"assets/FaregasConfiguracionView-Imz91Nti.js","sha256":"351E3902B844875E864276EE7AC5C08B78C8AAA242A8D7D214566AA66A14A713"},{"ruta":"assets/FaregasDashboardView-CCOpbV3-.js","sha256":"DE426770EB1BC1E41540C2F9833F8CF926B7B9A85F47978AD2CE1E7D28A25BE9"},{"ruta":"assets/FaregasFacturacionView-9wTdpOia.js","sha256":"204AC9DE5DC77082388B13E66A8814FFE989BB9A3DA77EAC53B9D870CC182BF1"},{"ruta":"assets/farenet1-DGbpV-KB.webp","sha256":"82E0BC73DF974875F9F39237B115236DBD1E8EFDE52F20BFE3EB20B09D8A7B46"},{"ruta":"assets/fecha-fiscal-dia-BL3SH4dC.js","sha256":"0BFC82E31E84177B8070808C9992842944C52A267BFB64471F5192CE58EE9316"},{"ruta":"assets/file-spreadsheet-BOheZAcr.js","sha256":"48DCE8B80BA01A8539DEA44C7B20694FE906502C90A18DAE23F66D489FA23327"},{"ruta":"assets/file-text-Cz78zdpH.js","sha256":"12D260144C4A0800CFABB35DA44402472EB413CCAEC97B1EA3BCAEEB1E1B7E63"},{"ruta":"assets/FormatoHtmlVariablesEditor-DU3Eazwy.js","sha256":"8B094DD0C58196E1FFF845DAC94C4A00A3D1C1E3D0B38AA06C5F5F686EE28F59"},{"ruta":"assets/FormatoHtmlVariablesEditor-LNJ5G4nR.css","sha256":"4EC314A49B2D274A2D7DED638CC8FE0B7AC193BBFFC991B6C2DE424BD62FE0F4"},{"ruta":"assets/index-_d3NCMJB.css","sha256":"39DD4690C5C3673530BD653C08B5C0B0C049201A7BE670082E35BA93858E30F6"},{"ruta":"assets/index-CVB901Bm.js","sha256":"D8795BC0122AF7E2E7ECEF988D6159098B0695895B459353DADBA134DF7BE7C7"},{"ruta":"assets/InicioView-D_51L2o8.js","sha256":"16CC1193867C2DACDECD8AA00C2130B5705FE89C0360C35DEF8B0CB4CCB161FB"},{"ruta":"assets/jsx-runtime-n5LQ9ujS.js","sha256":"AC8CFD5266E89970A24F3186C21A976B69D19A8A9EFA0101B72904FFBA16F39B"},{"ruta":"assets/list-ordered-CHMLSjOL.js","sha256":"57F5E04D82812E79281875B542F0B222C5237B6EC91F4DE245983FBDC07170C3"},{"ruta":"assets/NuevoCertificadoView-B-2XkwR8.js","sha256":"228E3222CD90976F4726CCC6D4A77B307FEF4C04E70A443E25412A3F3B692D72"},{"ruta":"assets/Paginacion-BbLd5Fgy.js","sha256":"5924B55F653FFF31C80F3ED25906BE61CA54B1953E60040A9FB7420BE8F3B6CD"},{"ruta":"assets/PagoStep-R34_4qxd.js","sha256":"4C0B0777BF8B57E2609DB30B526748568507E638A8F2047AE0B180E89A09513F"},{"ruta":"assets/pencil-line-CXkRW09A.js","sha256":"C64EEDB0ECFBF5450BCA20F5BD68D559CF7F93FDCEE41C97E6976C6EC6578586"},{"ruta":"assets/power-BBiARXqH.js","sha256":"73F42CA852B667BFBC369945314F77EA1EAC2CE46DA52C5C3D79EDBD7D3FA3A0"},{"ruta":"assets/ReportesFinancierosView-D9pQr9eZ.js","sha256":"A28AE45DBFAB120290F335C71AFEC88B30E30DBF498670A7DA1039CF129E4BF4"},{"ruta":"assets/rotate-ccw-Bh25lTOn.js","sha256":"B79DC3312B827C6610E65C02B39C044D704CD046E8E0B07866F3736ABEA70D5F"},{"ruta":"assets/save-CC3dNs4E.js","sha256":"8A97B429CF151C6D9D828DC78D8F643624282BE7983D3D0534CF09F5C68053BE"},{"ruta":"assets/shield-alert-Bai0Q5cv.js","sha256":"894A27C642B6CA5904F49F1032A568C989970F58786C399F1B281BF281F6F365"},{"ruta":"assets/shield-check-B3J6vmmq.js","sha256":"D4CDC303982CE1FE51652C48F8D4EE9CDCC085217B7FAB6A61D6C0F815C292EE"},{"ruta":"assets/SolicitudesOperacionView-BxTrLot_.js","sha256":"8388DC5E071DF14642E607F545DF7C83EB542F3F0540478E12B72902959CA296"},{"ruta":"assets/sparkles-CgYjqdPc.js","sha256":"AD1AF8E19C804F6D322882684E49B15A4F484EA8F6DA947B9C5B57BDDFA00B93"},{"ruta":"assets/square-pen-CPcMCQ4q.js","sha256":"69E32EE58C7411C1EF2670A2EB5173360B83E3B4839D9E879D12B6794878AF86"},{"ruta":"assets/trash-2-B5b_pbRG.js","sha256":"AE768D90A41A036D9E8B91F55A262194B1A06B90B33E51BAF2D1B354D79572E8"},{"ruta":"assets/usuariosValidacion-DGDEQn8M.js","sha256":"9D605B446219B48EC005807F03ADE2E0BE9DFFA37A353F42DFFAB683073F225C"},{"ruta":"assets/UsuariosView-eZntAXM-.js","sha256":"AD40A31D52FB8F6D4EE54070A270B1C94DFC35E1F3399D0F5DA0036E3D83D2A7"},{"ruta":"favicon.svg","sha256":"61BC9A161DE58248288E6905425D7180F0624C2865007B97D763FDAC12043A66"},{"ruta":"icons.svg","sha256":"B45FA506195CFCDEF406BA9F0C77B36DDC1A7C224040926EC70ABC2FDEA7B93A"},{"ruta":"img/fondo_cert2.png","sha256":"432C4C242A2EFA27FAE911C8E70287315D34499349A631F2B355EA584528ECF9"},{"ruta":"img/fondocert_U.png","sha256":"117803685BDCEAF6AE3F68EE3222CE9897B57966C7FF6CC91917C16985BF1058"},{"ruta":"index.html","sha256":"81D0BF3B4352246B7BD34976EB2277C25827E680094145C455FF5A04BB71AF20"},{"ruta":"robots.txt","sha256":"331EA9090DB0C9F6F597BD9840FD5B171830F6E0B3BA1CB24DFA91F0C95AEDC1"}],"indexAnterior":"81D0BF3B4352246B7BD34976EB2277C25827E680094145C455FF5A04BB71AF20","indicesConocidos":["1024E42C26EAADD57D3BEB1C9309944642E17938C8F15D6563E10713E3BF6495","112C00542B3C24BB3E691619F9029534CBB08D9BBC0C1D8CFADDE31D0473EADA","3364F921DE6BADCE8F634AC766EC7CB66200478BA1EA2B114955EF649773D472","34AF25BC6F411BAB359756E463ACB9F1CED352BA00EF722A64EE4409F839F5AA","787D6D07BAF1798C309C37EF4F7D1FC0F9D129D5798337097688885C3A6DDD0E","79065E54EF283A869D5039115F286C372933D416026EFB0F44993421F70C0D3F","81D0BF3B4352246B7BD34976EB2277C25827E680094145C455FF5A04BB71AF20","87FA58D44DC8D40C948608B64D81E792B902CD95EE0494954B4386EAF138EBAA","8DEB22BD45BB799042786CFE65B86991BA6170BC13EF498621A08C69F93EBEAE","D07A0790624C645A7CA65327E35CBBA1E2CF669B96E59100E758B0D20F8BB640","D4E2F7572A720833015CB1DB3B19CEED016D08538E45010021166E3C5012A469","D56093EEEA302DFC6666799F14C9DEC76B9EE1A15DA307F79A45E5FBB17D813C","D6B627693766D97FFFAB1C94E5EBE79870CCD686D9D31D63BB87A53AEC4791B9","E100D06BB69A46C549EFCB178B0624A3FC2EAF9BDE2F9F1A545F6394BFF7DE70"]}
'@ | ConvertFrom-Json

function Resolve-SafePath([string]$Root,[string]$Relative) {
    $absolute = [IO.Path]::GetFullPath($Root)
    $ancestors = [IO.DirectoryInfo]::new($absolute)
    while ($null -ne $ancestors) {
        if ($ancestors.Exists -and ($ancestors.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Ruta enlazada: $($ancestors.FullName)"
        }
        $ancestors = $ancestors.Parent
    }
    foreach ($part in ($Relative -split '[/\\]')) {
        if ($part -notmatch '^[a-zA-Z0-9_.-]+$' -or $part -in @('.','..') -or $part.EndsWith('.')) {
            throw "Ruta relativa incorrecta: $Relative"
        }
        $absolute = Join-Path $absolute $part
        if (Test-Path -LiteralPath $absolute) {
            if ((Get-Item -LiteralPath $absolute -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "Ruta enlazada: $absolute"
            }
        }
    }
    return $absolute
}

function Get-ShaOrEmpty([string]$Path) {
    if (!(Test-Path -LiteralPath $Path)) { return '' }
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "No es archivo: $Path" }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Assert-Sha([string]$Path,[AllowEmptyString()][string]$Expected) {
    $current = Get-ShaOrEmpty $Path
    if ($current -ne $Expected) { throw "BASE_NO_COINCIDE | $Path | actual=$current | esperado=$Expected" }
}

function Copy-Checked([string]$From,[string]$To,[string]$Hash) {
    Assert-Sha $From $Hash
    New-Item -ItemType Directory -Path (Split-Path -Parent $To) -Force | Out-Null
    $temp = Join-Path (Split-Path -Parent $To) ('.faregas-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        Copy-Item -LiteralPath $From -Destination $temp
        Assert-Sha $temp $Hash
        if (Test-Path -LiteralPath $To) { [IO.File]::Replace($temp,$To,[NullString]::Value) }
        else { [IO.File]::Move($temp,$To) }
        Assert-Sha $To $Hash
    } finally {
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
    }
}

function Resolve-ExclusiveListener {
    $listeners = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3001)
    $owners = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
    if ($owners.Count -eq 0) { return $null }
    if ($owners.Count -ne 1) { throw 'Puerto 3001 con múltiples propietarios. No se puede aislar FAREGAS.' }
    $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $owners[0])
    if (!$p -or $p.Name -ne 'node.exe' -or !$p.ExecutablePath) {
        throw 'El PID de 3001 no corresponde a Node.js.'
    }
    $absoluteEntry = $p.CommandLine -match '(?i)(?:^|[\s"])(?:C:[/\\]FAREGAS[/\\]BACKEND[/\\]app\.js)(?=$|[\s"])'
    if (!$absoluteEntry) {
        $parent = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $p.ParentProcessId)
        $verifiedParent = $parent -and $parent.Name -eq 'powershell.exe' -and $parent.CreationDate -le $p.CreationDate -and
            $parent.CommandLine -match '(?i)(?:^|\s)-File\s+"?C:[/\\]FAREGAS[/\\]INSTALL[/\\]iniciar-faregas\.ps1(?=$|[\s"])'
        if (!$verifiedParent -or $p.ExecutablePath -notmatch '(?i)^C:[/\\]FAREGAS[/\\]runtime[/\\]node[/\\]' -or
            $p.CommandLine -notmatch '(?i)(?:^|\s)"?(?:\.[/\\])?app\.js"?\s*$') {
            throw 'El PID de 3001 no demuestra ejecutar el backend exclusivo de FAREGAS.'
        }
    }
    return $p
}

function Stop-ExclusiveListener {
    $listener = Resolve-ExclusiveListener
    if (!$listener) { return }
    $proc = Get-Process -Id $listener.ProcessId
    $null = $proc.Handle
    try {
        $again = Resolve-ExclusiveListener
        if (!$again -or $again.ProcessId -ne $listener.ProcessId -or $again.CreationDate -ne $listener.CreationDate) {
            throw 'El propietario de 3001 cambió durante la comprobación.'
        }
        # Intento ordenado primero; si no cierra en 3s, cierre controlado del proceso exclusivo verificado.
        $null = $proc.CloseMainWindow()
        if (!$proc.WaitForExit(3000)) {
            $proc.Kill()
            if (!$proc.WaitForExit(15000)) { throw 'FAREGAS todavía está activo.' }
        }
    } finally { $proc.Dispose() }
    if (Resolve-ExclusiveListener) { throw 'El proceso fue relanzado externamente. Revisar el supervisor exclusivo antes de reintentar.' }
}

function Start-ExclusiveBackend {
    if (Resolve-ExclusiveListener) { throw 'El puerto 3001 está ocupado.' }
    Assert-Sha $launcher $Sha256Arranque
    $powershell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
    Start-Process -FilePath $powershell -WindowStyle Hidden -WorkingDirectory $backend -ArgumentList @(
        '-NoProfile','-NonInteractive','-File',('"' + $launcher + '"')
    )
    $limite = [datetime]::UtcNow.AddSeconds(45)
    while ([datetime]::UtcNow -lt $limite) {
        $listener = Resolve-ExclusiveListener
        if ($listener) {
            try {
                $health = Invoke-RestMethod -Uri "$api/api/health" -TimeoutSec 3 -MaximumRedirection 0
                if ($health.status -eq 'online' -and $health.database -ne 'disabled') {
                    $ping = Invoke-WebRequest -Uri "$api/api/faregas/ping" -UseBasicParsing -TimeoutSec 3 -MaximumRedirection 0
                    if ($ping.StatusCode -eq 200) { return }
                }
            } catch { Write-Verbose 'Esperando comprobación HTTP del Node FAREGAS.' }
        }
        Start-Sleep -Seconds 1
    }
    throw 'FAREGAS no confirmó health y ping HTTP en 3001.'
}

function Assert-Api {
    $health = Invoke-RestMethod -Uri "$api/api/health" -TimeoutSec 5 -MaximumRedirection 0
    if ($health.status -ne 'online' -or $health.database -eq 'disabled') { throw 'FAREGAS health no está operativo.' }
    $ping = Invoke-WebRequest -Uri "$api/api/faregas/ping" -UseBasicParsing -TimeoutSec 5 -MaximumRedirection 0
    if ($ping.StatusCode -ne 200) { throw 'El ping de FAREGAS no respondió HTTP 200.' }
}

function Check-Configuration {
    foreach ($folder in @($backend,$frontend,$install,$backupBack,$backupFront)) {
        if (!(Test-Path -LiteralPath $folder -PathType Container)) { throw "Falta la carpeta $folder." }
    }
    Assert-Sha (Resolve-SafePath $install 'iniciar-faregas.ps1') $Sha256Arranque
    $receipt = Resolve-SafePath $backupBack 'manifiesto.sha256'
    if (Test-Path -LiteralPath $receipt) {
        $accepted = @(
            '57971112662cc13fbd8dc4e14b194f8893f45cb9d34188663725409fc437e8ae',
            'fb680ee571173a179878fa1d684b92ea05074244915e06919a52379788ed89a9',
            '6a6c235d183f1d7524ff85c0cdce5cc46668a5283437a3d44116d9cf16167d23',
            'c9a9480a2c62265f19cccfd53104453cf3e86f174bf911000b3fb66308c8f6ac',
            '07a32fb977c267501f12af1fd5ffbe2560193eae03bf9c35f54d7db063766d2f'
        )
        if ((Get-Content -LiteralPath $receipt -Raw).Trim() -notin $accepted) {
            throw "Recibo de respaldo desconocido: $receipt"
        }
    }
    foreach ($guard in $manifest.compatibilidadBackend) {
        Assert-Sha (Resolve-SafePath $backend $guard.ruta) $guard.sha256
    }
}

function Get-RecoveryPlan {
    Check-Configuration
    foreach ($entry in $manifest.backend) {
        $dest = Resolve-SafePath $backend $entry.ruta
        $current = Get-ShaOrEmpty $dest
        if ($current -notin @($entry.base,$entry.sha256)) {
            throw "BACKEND_DESCONOCIDO | $dest | SHA256=$current"
        }
        $src = $null
        if ($entry.base) {
            $src = Resolve-SafePath $backupBack ('backend/' + $entry.ruta)
            Assert-Sha $src $entry.base
        }
        if ($current -ne $entry.base) {
            [pscustomobject]@{Tipo='backend';Ruta=$entry.ruta;Destino=$dest;Origen=$src;Antes=$current;Despues=$entry.base}
        }
    }
    foreach ($entry in ($manifest.compatibilidadFrontend | Sort-Object { $_.ruta -eq 'index.html' })) {
        $dest = Resolve-SafePath $frontend $entry.ruta
        $current = Get-ShaOrEmpty $dest
        if ($current -eq $entry.sha256) { continue }
        $new = @($manifest.frontend | Where-Object ruta -eq $entry.ruta)
        if ($entry.ruta -eq 'index.html') {
            if ($current -notin $manifest.indicesConocidos) { throw "INDEX_DESCONOCIDO | $dest | SHA256=$current" }
        } elseif ($current -and ($new.Count -ne 1 -or $current -ne $new[0].sha256)) {
            throw "ASSET_DESCONOCIDO | $dest | SHA256=$current"
        }
        $src = Resolve-SafePath $backupFront $entry.ruta
        Assert-Sha $src $entry.sha256
        [pscustomobject]@{Tipo='frontend';Ruta=$entry.ruta;Destino=$dest;Origen=$src;Antes=$current;Despues=$entry.sha256}
    }
}

function Apply-File([string]$Dest,[string]$Source,[AllowEmptyString()][string]$FromHash,[AllowEmptyString()][string]$ToHash) {
    Assert-Sha $Dest $FromHash
    if ($ToHash) { Copy-Checked $Source $Dest $ToHash }
    elseif ($FromHash) { Remove-Item -LiteralPath $Dest }
    Assert-Sha $Dest $ToHash
}

function Assert-Recovered {
    foreach ($entry in $manifest.backend) {
        Assert-Sha (Resolve-SafePath $backend $entry.ruta) $entry.base
    }
    foreach ($entry in $manifest.compatibilidadFrontend) {
        Assert-Sha (Resolve-SafePath $frontend $entry.ruta) $entry.sha256
    }
    Check-Configuration
    $null = Resolve-ExclusiveListener
    Assert-Api
}

if (!$Aplicar) {
    $null = Resolve-ExclusiveListener
    $plan = @(Get-RecoveryPlan)
    $plan | Select-Object Tipo,Ruta,Antes,Despues | Format-Table -AutoSize
    Write-Host "Prevalidación correcta. Cambios previstos: $($plan.Count)."
    return
}
if (!$AutorizarReinicioFaregas) { throw 'La recuperación exige -AutorizarReinicioFaregas.' }
$lock = [Threading.Mutex]::new($false,'Global\FAREGAS_CAJA015_LOCAL_INSTALL')
$locked = $false
try {
    $locked = $lock.WaitOne(0)
    if (!$locked) { throw 'Hay otra instalación FAREGAS en curso.' }
    $listener = Resolve-ExclusiveListener
    $plan = @(Get-RecoveryPlan)
    $backendChange = @($plan | Where-Object Tipo -eq 'backend').Count -gt 0
    $restart = $backendChange -or !$listener
    if (!$restart) { Assert-Api }
    $run = Resolve-SafePath $backupRoot ('RECUPERACION_CAJA015_' + [guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $run
    foreach ($entry in $plan) {
        $entry | Add-Member NotaAplicada $false
        $snapshot = Resolve-SafePath $run ($entry.Tipo + '/' + $entry.Ruta)
        if ($entry.Antes) { Copy-Checked $entry.Destino $snapshot $entry.Antes }
        else { Assert-Sha $entry.Destino '' }
    }
    $plan | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Resolve-SafePath $run 'plan.json') -Encoding UTF8
    Write-Host "Respaldo de estado previo a la recuperación: $run"
    $nodeAttempt = $false
    try {
        if ($restart -and $listener) { Stop-ExclusiveListener }
        foreach ($entry in $plan | Where-Object Tipo -eq 'backend') {
            $entry.NotaAplicada = $true
            Apply-File $entry.Destino $entry.Origen $entry.Antes $entry.Despues
        }
        if ($restart) {
            $nodeAttempt = $true
            Start-ExclusiveBackend
        }
        foreach ($entry in $plan | Where-Object Tipo -eq 'frontend') {
            $entry.NotaAplicada = $true
            Apply-File $entry.Destino $entry.Origen $entry.Antes $entry.Despues
        }
        Assert-Recovered
        Write-Host 'Recuperación verificada. Backend anterior, index anterior y assets correspondientes. Health y ping aprobados.'
    } catch {
        $errorRecuperacion = $_
        try {
            $aplicados = @($plan | Where-Object NotaAplicada)
            foreach ($entry in $aplicados) {
                $state = Get-ShaOrEmpty $entry.Destino
                if ($state -notin @($entry.Antes,$entry.Despues)) { throw "Cambio externo durante la recuperación: $($entry.Destino)" }
                if ($entry.Antes) { Assert-Sha (Resolve-SafePath $run ($entry.Tipo + '/' + $entry.Ruta)) $entry.Antes }
            }
            if ($restart) {
                $now = Resolve-ExclusiveListener
                if ($now) { Stop-ExclusiveListener }
                elseif ($nodeAttempt) {
                    throw 'El lanzador pudo quedar iniciando sin listener verificable. Coordine su cierre antes de recuperar desde el respaldo indicado.'
                }
            }
            foreach ($entry in $aplicados | Sort-Object { $_.Ruta -eq 'index.html' }) {
                if ((Get-ShaOrEmpty $entry.Destino) -ne $entry.Antes) {
                    Apply-File $entry.Destino (Resolve-SafePath $run ($entry.Tipo + '/' + $entry.Ruta)) $entry.Despues $entry.Antes
                }
            }
            if ($restart -and $listener) { Start-ExclusiveBackend }
            if ($listener) { Assert-Api }
            Write-Warning 'Se restauró el estado de archivos anterior al intento de recuperación.'
        } catch {
            throw "Recuperación fallida y reversión detenida por seguridad. Respaldo: $run | Falla inicial: $errorRecuperacion | Reversión: $_"
        }
        throw "Recuperación fallida. El estado anterior al intento fue restaurado desde $run. Causa: $errorRecuperacion"
    }
} finally {
    if ($locked) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
