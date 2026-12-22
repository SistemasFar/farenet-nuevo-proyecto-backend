import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

RELEASE = "FAREGAS_NUBEFACT_DEMO_OPERATIVO_AWS"
SHA_DB_AWS = "132C87344D64265D7D6ACFBDC37553801C44988D006C6EC39E980FC33064E333"
SHA_VALIDADOR_BASE = "C565D1A2E8E01C6894C875B0AC7F7371D58003B6B505A266B437DD7132264765"
SHA_ZIP_MINIMO = "925A0180E400A7893761FEB7FF7B327540B6074D80BF7044E2456E81AF1ABC39"


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest().upper()


def dump_json(data) -> bytes:
    return (json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--zip-minimo", type=Path, required=True)
    parser.add_argument("--verificador-v2", type=Path, required=True)
    parser.add_argument("--staging", type=Path, required=True)
    parser.add_argument("--destino", type=Path, required=True)
    args = parser.parse_args()

    source = Path(__file__).resolve().parent
    orig_bytes = args.zip_minimo.read_bytes()
    if sha(orig_bytes) != SHA_ZIP_MINIMO:
        raise RuntimeError(f"ZIP mínimo original inesperado: {sha(orig_bytes)}")

    with ZipFile(args.zip_minimo) as z:
        validador_bytes = z.read("config/environment-validator.js")
        env_example_bytes = z.read("faregas-demo.env.example")
        compat_orig = json.loads(z.read("COMPATIBILIDAD.json").decode("utf-8"))

    # Actualizar únicamente la huella esperada de config/database.js a la versión aprobada de AWS (V2)
    compat_actualizada = {
        "origen": "Referencias probadas (8/9 locales + config/database.js AWS aprobado por V2).",
        "archivosBackend": []
    }
    for row in compat_orig["archivosBackend"]:
        if row["ruta"] == "config/database.js":
            compat_actualizada["archivosBackend"].append({
                "ruta": "config/database.js",
                "sha256": SHA_DB_AWS,
                "nota": "Conservado de AWS; validado con Verificar-DatabaseDemoAws.cjs V2 (pg 8.21.0)."
            })
        else:
            compat_actualizada["archivosBackend"].append(row)

    payload = {
        "config/environment-validator.js": validador_bytes,
        "Iniciar-FaregasDemo.cjs": (source / "Iniciar-FaregasDemo.cjs").read_bytes(),
        "Verificar-DatabaseDemoAws.cjs": args.verificador_v2.read_bytes(),
        "faregas-demo.env.example": env_example_bytes,
        "COMPATIBILIDAD.json": dump_json(compat_actualizada),
        "README.md": (source / "README.md").read_bytes(),
    }

    manifest = {
        "version": RELEASE,
        "baseValidador": SHA_VALIDADOR_BASE,
        "databaseAwsConservado": SHA_DB_AWS,
        "paqueteMinimoReferencia": {
            "archivo": args.zip_minimo.name,
            "sha256": SHA_ZIP_MINIMO
        },
        "archivos": [
            {"ruta": k, "sha256": sha(v)}
            for k, v in sorted(payload.items())
        ]
    }
    payload["MANIFIESTO.json"] = dump_json(manifest)

    installer_txt = (source / "Instalar-FaregasDemoOperativo.ps1").read_text(encoding="utf-8-sig")
    installer_txt = installer_txt.replace("__MANIFEST_SHA256__", sha(payload["MANIFIESTO.json"]))
    payload["Instalar-FaregasDemoOperativo.ps1"] = installer_txt.encode("utf-8-sig")

    sums = "".join(f"{sha(v)}  {k}\n" for k, v in sorted(payload.items()))
    payload["SHA256SUMS.txt"] = sums.encode("ascii")

    args.staging.mkdir(parents=True, exist_ok=False)
    for rel, data in payload.items():
        p = args.staging / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    args.destino.mkdir(parents=True, exist_ok=True)
    zip_path = args.destino / f"{RELEASE}.zip"
    if zip_path.exists():
        raise RuntimeError(f"El destino ya existe (no sobrescribir): {zip_path}")
    with ZipFile(zip_path, "x", ZIP_DEFLATED, compresslevel=6) as archive:
        for rel in sorted(payload):
            archive.write(args.staging / rel, rel)
    with ZipFile(zip_path) as archive:
        assert sorted(archive.namelist()) == sorted(payload)
        assert all(archive.read(k) == v for k, v in payload.items())

    digest = sha(zip_path.read_bytes())
    zip_path.with_suffix(".zip.sha256").write_text(f"{digest}  {zip_path.name}\n", encoding="ascii")
    print(zip_path)
    print(f"{digest} | {len(payload)} entradas")


if __name__ == "__main__":
    main()

