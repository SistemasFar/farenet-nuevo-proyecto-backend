CREATE TABLE public.moneda (
    key character varying(20) NOT NULL,
    codigosunat character varying(3) NOT NULL,
    nombre character varying(75),
    simbolo character varying(5),
    txtcontabilidad character varying(1),
    valorcambio double precision NOT NULL,
    CONSTRAINT moneda_pkey PRIMARY KEY (key)
);

CREATE TABLE public.formapago (
    key character varying(20) NOT NULL,
    codigoofisis character varying(255),
    nombre character varying(200),
    CONSTRAINT formapago_pkey PRIMARY KEY (key)
);

CREATE TABLE public.entidadfinanciera (
    key character varying(20) NOT NULL,
    ctabcoofisis character varying(255),
    nombre character varying(75),
    CONSTRAINT entidadfinanciera_pkey PRIMARY KEY (key)
);

CREATE TABLE public.cuentacorriente (
    key character varying(20) NOT NULL,
    nroctacorriente character varying(50),
    entidadfinanciera_key character varying(20),
    moneda_key character varying(20),
    ctacontableofisis character varying(255),
    ctacteofisis character varying(255),
    codcptoofisis character varying(255),
    enable boolean,
    empresa_key character varying(10),
    cod_cptoofisis character varying(255),
    cta_contableofisis character varying(255),
    cta_cteofisis character varying(255),
    CONSTRAINT cuentacorriente_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tarjeta (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT tarjeta_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tipocontado (
    key character varying(20) NOT NULL,
    nombre character varying(200),
    CONSTRAINT tipocontado_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tipodocumentoidentidad (
    key character varying(20) NOT NULL,
    nombre character varying(75) NOT NULL,
    codigosunat character varying(1),
    CONSTRAINT tipodocumentoidentidad_pkey PRIMARY KEY (key)
);

CREATE TABLE public.pais (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    CONSTRAINT pais_pkey PRIMARY KEY (key)
);

CREATE TABLE public.departamento (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    pais_key character varying(20),
    CONSTRAINT departamento_pkey PRIMARY KEY (key)
);

CREATE TABLE public.provincia (
    key character varying(20) NOT NULL,
    nombre character varying(200),
    departamento_key character varying(20),
    CONSTRAINT provincia_pkey PRIMARY KEY (key)
);

CREATE TABLE public.distrito (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    provincia_key character varying(20),
    CONSTRAINT distrito_pkey PRIMARY KEY (key)
);

CREATE TABLE public.persona (
    nrodocumentoidentidad character varying(20) NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    apellidos character varying(200),
    direccion character varying(500),
    email character varying(150),
    nombrerazonsocial character varying(500),
    nombres character varying(200),
    telefono character varying(100),
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    departamento_key character varying(20),
    distrito_key character varying(20),
    pais_key character varying(20),
    provincia_key character varying(20),
    tipodocumentoidentidad_key character varying(20),
    persona_contacto character varying(250),
    CONSTRAINT persona_pkey PRIMARY KEY (nrodocumentoidentidad)
);

CREATE TABLE public.seriedocumentobase (
    id bigint NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    autorizacionsunat character varying(255),
    codigoproveedor character varying(255),
    nroactualinforme bigint,
    nroactualinspeccion bigint,
    nroidinspeccion bigint,
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    planta_key character varying(20),
    nroactualboleta bigint NOT NULL,
    nroactualfactura bigint NOT NULL,
    serieboleta character varying(150) NOT NULL,
    seriefactura character varying(150) NOT NULL,
    nroactualnotacreditoboleta bigint NOT NULL,
    nroactualnotacreditofactura bigint NOT NULL,
    serienotacreditoboleta character varying(150) NOT NULL,
    serienotacreditofactura character varying(255) NOT NULL,
    nroactualboletamanual bigint,
    nroactualfacturamanual bigint,
    nroactualincorporacion bigint,
    CONSTRAINT seriedocumentobase_pkey PRIMARY KEY (id)
);

CREATE TABLE public.categoria (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    keymtc integer,
    CONSTRAINT categoria_pkey PRIMARY KEY (key)
);

CREATE TABLE public.vehiculoclase (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT vehiculoclase_pkey PRIMARY KEY (key)
);

CREATE TABLE public.marca (
    key character varying(20) NOT NULL,
    nombre character varying(150),
    CONSTRAINT marca_pkey PRIMARY KEY (key)
);

CREATE TABLE public.modelo (
    key character varying(20) NOT NULL,
    nombre character varying(150),
    CONSTRAINT modelo_pkey PRIMARY KEY (key)
);

CREATE TABLE public.combustible (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT combustible_pkey PRIMARY KEY (key)
);

CREATE TABLE public.color (
    key character varying(20) NOT NULL,
    nombre character varying(75) NOT NULL,
    CONSTRAINT color_pkey PRIMARY KEY (key)
);

CREATE TABLE public.carroceria (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT carroceria_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tipopoliza (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    CONSTRAINT tipopoliza_pkey PRIMARY KEY (key)
);

CREATE TABLE public.aseguradora (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    keymtc integer,
    tipopoliza_key character varying(20),
    tipo_poliza_key character varying(20),
    CONSTRAINT aseguradora_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tarjetapropiedad (
    id bigint NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    nroplaca character varying(20),
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    propietario_nrodocumentoidentidad character varying(20),
    CONSTRAINT tarjetapropiedad_pkey PRIMARY KEY (id)
);

CREATE TABLE public.vehiculo (
    nromotor character varying(255) NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    alto double precision NOT NULL,
    ancho double precision NOT NULL,
    aniofabricacion integer,
    cargautil double precision NOT NULL,
    categoriaextra character varying(255),
    distanciaeje1 real NOT NULL,
    distanciaeje2 real NOT NULL,
    distanciaeje3 real NOT NULL,
    distanciaeje4 real NOT NULL,
    fechfintarjetapropiedad timestamp without time zone,
    fechiniciotarjetapropiedad timestamp without time zone,
    kilometraje double precision NOT NULL,
    longitud double precision NOT NULL,
    nroasientos integer,
    nrocilindros integer,
    nroejes integer,
    nropasajeros integer,
    nropisos integer,
    nroplacaantigua character varying(255),
    nropuertas integer,
    nroruedas integer,
    nrosalidaemergencia integer,
    nroserie character varying(255),
    nrosoat character varying(255),
    pesobruto double precision NOT NULL,
    pesoseco double precision NOT NULL,
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    aseguradora_key character varying(20),
    carroceria_key character varying(20),
    categoria_key character varying(20),
    color_key character varying(20),
    combustible_key character varying(20),
    marca_key character varying(20),
    marcacarroceria character varying(20),
    modelo_key character varying(20),
    vehiculoclase_key character varying(20),
    tipopoliza_key character varying(20),
    tarjetapropiedad_id bigint,
    codigocertificado character varying(255),
    empcertificadoragas character varying(255),
    fechemision timestamp without time zone,
    sindctos boolean,
    empcertificadoragas_key integer,
    certificadora_gas_key integer,
    CONSTRAINT vehiculo_pkey PRIMARY KEY (nromotor)
);

ALTER TABLE public.cuentacorriente ADD CONSTRAINT fk_9taqg6l0vahili1h3s1arehs7 FOREIGN KEY (entidadfinanciera_key) REFERENCES public.entidadfinanciera(key);

ALTER TABLE public.cuentacorriente ADD CONSTRAINT fk_b8xp61pxiq96atugrnavo8o6 FOREIGN KEY (moneda_key) REFERENCES public.moneda(key);
