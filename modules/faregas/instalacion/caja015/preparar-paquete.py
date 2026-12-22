import argparse
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

BACKEND_FILES = {
    "controllers/faregas-pagos.controller.js",
    "routes/faregas-certificados.routes.js", "routes/faregas-pagos.routes.js",
    "services/faregas-auth.service.js", "services/faregas-caja-resumen.service.js",
    "services/faregas-caja.service.js", "services/faregas-dashboard.service.js",
    "services/faregas-duplicados.service.js", "services/faregas-pagos.service.js",
    "services/faregas-permisos-sensibles.constants.js",
    "services/faregas-reporte-financiero.service.js",
    "services/faregas-venta-directa-canonica.service.js",
}
GUARDS = [
    "services/faregas-cuenta-bancaria.service.js", "services/faregas-nubefact-config.service.js",
    "services/faregas-resumen-tributario.service.js", "services/faregas-correlativos-nubefact.service.js",
    "services/faregas-usuarios.service.js", "services/faregas-permisos-sensibles.service.js",
    "routes/faregas.routes.js", "routes/faregas-dashboard.routes.js",
    "middlewares/faregas-auth.middleware.js", "middlewares/faregas-permisos.middleware.js",
]
ROOT = "modules/faregas/"
SERIES = "FAREGAS_SERIES_PERMISOS_INCREMENTAL"
RELEASE = "FAREGAS_CAJA015_INCREMENTAL_AWS"


def sha(data):
    return hashlib.sha256(data).hexdigest().upper()


def dump_json(data):
    return (json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def norm_entry(name):
    return name.replace("\\", "/").removeprefix("./")


def archive_subset(path, selected):
    with ZipFile(path) as archive:
        return {norm_entry(name): archive.read(name) for name in archive.namelist()
                if norm_entry(name) in selected}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--frontend-dist", type=Path, required=True)
    parser.add_argument("--artefactos", type=Path, required=True)
    parser.add_argument("--staging", type=Path, required=True)
    parser.add_argument("--destino", type=Path, required=True)
    parser.add_argument("--ensayo-backend", type=Path)
    args = parser.parse_args()

    source = Path(__file__).resolve().parent
    backend = source.parents[3]
    tests = {"backend": 94, "frontend": 142, "postgresql": "17.12"}
    paths = {
        "base": args.artefactos / "faregas-backend-deploy.zip",
        "banco": args.artefactos / "FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip",
        "nubefact": args.artefactos / "FAREGAS_AWS_INCREMENTAL_NUBEFACT_DESHABILITADO.zip",
        "series_permisos": args.artefactos / SERIES / "FAREGAS_BACKEND_SERIES_PERMISOS_INCREMENTAL.zip",
        "frontend_series": args.artefactos / SERIES / "FAREGAS_FRONTEND_SERIES_PERMISOS_INCREMENTAL.zip",
    }
    sha_paths = {key: sha(path.read_bytes()) for key, path in paths.items()}
    manifest_series_file = args.artefactos / SERIES / "Nueva carpeta" / "MANIFIESTO_SHA256.json"
    prior = json.loads(manifest_series_file.read_text(encoding="utf-8-sig"))
    for group, key in (("backend", "series_permisos"), ("frontend", "frontend_series")):
        if sha_paths[key] != prior["paquetes"][group]["sha256"].upper():
            raise RuntimeError(f"Huella incorrecta del paquete previo {key}")
    bank_hash = (args.artefactos / (paths["banco"].name + ".sha256")).read_text(encoding="utf-8-sig").split()[0]
    if bank_hash.upper() != sha_paths["banco"]:
        raise RuntimeError("Huella incorrecta del paquete bancario 013")

    selected = {ROOT + name for name in BACKEND_FILES | set(GUARDS)}
    baseline = {}
    for key in ("base", "banco", "nubefact", "series_permisos"):
        for rel, data in archive_subset(paths[key], selected).items():
            baseline[rel] = (sha(data), paths[key].name)

    payload = {}
    replacements = []
    for name in sorted(BACKEND_FILES):
        path = ROOT + name
        content = (backend / path).read_bytes()
        base, provenance = baseline.get(path, ("", "nuevo"))
        if not base and name not in {"services/faregas-caja.service.js", "services/faregas-caja-resumen.service.js"}:
            raise RuntimeError(f"Falta referencia del archivo existente {path}")
        entry = "backend/" + path
        payload[entry] = content
        replacements.append({"ruta": path, "paquete": entry, "base": base,
                             "sha256": sha(content), "origenBase": provenance})

    guards = [{"ruta": ROOT + name, "sha256": baseline[ROOT + name][0],
               "origenBase": baseline[ROOT + name][1]} for name in sorted(GUARDS)]
    front_base = [{"ruta": entry["ruta"], "sha256": entry["sha256Publicado"]}
                  for entry in prior["frontendBuildCompleto"] if not entry["conservarConfiguracion"]]
    prior_front = archive_subset(paths["frontend_series"], {entry["ruta"] for entry in front_base})
    for guard in front_base:
        if guard["ruta"] in prior_front and sha(prior_front[guard["ruta"]]) != guard["sha256"]:
            raise RuntimeError(f"Archivo frontend previo inconsistente: {guard['ruta']}")

    dist = args.frontend_dist
    assets = []
    for file in sorted(dist.rglob("*")):
        if not file.is_file():
            continue
        rel = file.relative_to(dist).as_posix()
        if rel != "index.html" and not rel.startswith("assets/"):
            continue
        if file.suffix not in {".js", ".css", ".png", ".webp", ".svg", ".jpg", ".ico", ".woff", ".woff2", ".html"}:
            raise RuntimeError(f"Tipo inesperado de artefacto frontend: {rel}")
        data = file.read_bytes()
        entry = "frontend/" + rel
        payload[entry] = data
        assets.append({"ruta": rel, "paquete": entry, "sha256": sha(data)})
    if len(assets) < 2 or not any(entry["ruta"] == "index.html" for entry in assets):
        raise RuntimeError("Falta build frontend")
    refs = {part.decode("ascii") for part in re.findall(rb"/assets/[A-Za-z0-9_.-]+", payload["frontend/index.html"])}
    if not refs or any("frontend" + ref not in payload for ref in refs):
        raise RuntimeError("El index tiene referencias sin artefacto compilado")
    for path in ("Prevalidar-Caja015.sql", "Verificar-Caja015.sql", "README.md"):
        payload[path] = (source / path).read_bytes()
    migration = "015_fg_confirmacion_y_devolucion_caja.sql"
    payload[migration] = (backend / ROOT / "database/migrations" / migration).read_bytes()

    manifest = {
        "version": RELEASE, "backend": replacements, "frontend": assets,
        "compatibilidadBackend": guards, "compatibilidadFrontend": front_base,
        "indexAnterior": next(row["sha256"] for row in front_base if row["ruta"] == "index.html"),
        "artefactosReferencia": {paths[key].name: digest for key, digest in sha_paths.items()},
        "pruebas": tests,
        "payload": [{"paquete": name, "sha256": sha(value)} for name, value in sorted(payload.items())],
    }
    payload["MANIFIESTO.json"] = dump_json(manifest)
    install = (source / "Instalar-FaregasCaja015.ps1").read_text(encoding="utf-8-sig")
    install = install.replace("__MANIFEST_SHA256__", sha(payload["MANIFIESTO.json"]))
    payload["Instalar-FaregasCaja015.ps1"] = install.encode("utf-8-sig")
    sums = "".join(f"{sha(contents)}  {name}\n" for name, contents in sorted(payload.items()))
    payload["SHA256SUMS.txt"] = sums.encode("ascii")

    args.staging.mkdir(parents=True, exist_ok=False)
    for path, data in payload.items():
        file = args.staging / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
    if args.ensayo_backend:
        overlay = args.ensayo_backend
        overlay.mkdir(parents=True, exist_ok=False)
        for group in ("base", "banco", "nubefact", "series_permisos"):
            with ZipFile(paths[group]) as archive:
                for entry in archive.namelist():
                    rel = norm_entry(entry)
                    if (not rel.endswith(".js") or not rel.startswith((ROOT, "config/", "global-auth/", "controllers/"))
                            or any(part in rel for part in ("/tests/", "/scripts/", "..", "node_modules"))):
                        continue
                    target = overlay / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(archive.read(entry))
        for row in replacements:
            (overlay / row["ruta"]).write_bytes(payload[row["paquete"]])

    args.destino.mkdir(parents=True, exist_ok=True)
    zip_path = args.destino / f"{RELEASE}.zip"
    with ZipFile(zip_path, "x", ZIP_DEFLATED, compresslevel=6) as archive:
        for name in sorted(payload):
            archive.write(args.staging / name, name)
    with ZipFile(zip_path) as archive:
        assert sorted(archive.namelist()) == sorted(payload)
        assert all(archive.read(name) == value for name, value in payload.items())
    digest = sha(zip_path.read_bytes())
    zip_path.with_suffix(".zip.sha256").write_text(f"{digest}  {zip_path.name}\n", encoding="ascii")
    print(zip_path)
    print(f"{digest} | {len(replacements)} backend | {len(assets)} frontend | {len(payload)} entradas")


if __name__ == "__main__":
    main()
