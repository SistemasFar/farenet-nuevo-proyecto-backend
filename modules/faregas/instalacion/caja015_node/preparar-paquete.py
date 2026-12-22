import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED


def sha(data):
    return hashlib.sha256(data).hexdigest().upper()


def main():
    args = argparse.ArgumentParser()
    args.add_argument("base_verificada", type=Path)
    args.add_argument("destino", type=Path)
    options = args.parse_args()
    origen = options.base_verificada
    destino = options.destino
    referencia = "2F219E439E0ED087B55D35ED14E89CA4E3553524A5C75D7FAE84ADDCDDEBB976"
    if sha(origen.read_bytes()) != referencia:
        raise RuntimeError("SHA-256 inesperado del ZIP base autorizado")
    src = Path(__file__).resolve().parent
    with ZipFile(origen) as original:
        manifest = json.loads(original.read("MANIFIESTO.json"))
        app = {}
        for entrada in manifest["backend"] + manifest["frontend"]:
            nombre = entrada["paquete"]
            if not nombre.startswith(("frontend/", "backend/")) or ".." in nombre.split("/"):
                raise RuntimeError("Ruta inesperada en el ZIP base")
            contenido = original.read(nombre)
            if sha(contenido) != entrada["sha256"]:
                raise RuntimeError(f"Archivo del ZIP base con hash inesperado: {nombre}")
            app[nombre] = contenido

        sonda = "Verificar-Caja015-SoloLectura.cjs"
        sonda_original = original.read(sonda)
        if sha(sonda_original) != next(e["sha256"] for e in manifest["payload"] if e["paquete"] == sonda):
            raise RuntimeError("Huella inesperada de la sonda")
    nuevo = {**app, sonda: sonda_original, "README.md": (src / "README.md").read_bytes()}
    nombre_manifest = "MANIFIESTO.json"
    manifest["version"] = "FAREGAS_CAJA015_AWS_FINAL_AUTORIZADO"
    manifest["metodoDespliegue"] = "Aplicacion solo con sonda PostgreSQL de lectura"
    manifest["referenciaZipBase"] = referencia
    manifest["pruebas"]["sondaPostgresql"] = "17.12 TLS 013 y 015"
    manifest["pruebas"]["instaladorNode"] = "Instalación y reversión simuladas con autorización explícita"
    manifest["payload"] = [{"paquete": nombre, "sha256": sha(datos)} for nombre, datos in sorted(nuevo.items())]
    nuevo[nombre_manifest] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    nombre_instalador = "Instalar-FaregasCaja015.ps1"
    instalador = (src / nombre_instalador).read_text(encoding="utf-8-sig")
    nuevo[nombre_instalador] = instalador.replace("__MANIFEST_SHA256__", sha(nuevo[nombre_manifest])).encode("utf-8-sig")
    nuevo["SHA256SUMS.txt"] = "".join(f"{sha(datos)}  {nombre}\n" for nombre, datos in sorted(nuevo.items())).encode("ascii")
    destino.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(destino, "x", compression=ZIP_DEFLATED) as resultado:
        for nombre, datos in sorted(nuevo.items()):
            resultado.writestr(nombre, datos)
    with ZipFile(destino) as resultado:
        if set(resultado.namelist()) != set(nuevo) or any(resultado.read(n) != data for n, data in nuevo.items()):
            raise RuntimeError("Contenido inesperado en el ZIP final")
    huella = sha(destino.read_bytes())
    destino.with_suffix(".zip.sha256").write_text(f"{huella}  {destino.name}\n", encoding="ascii")
    print(f"{destino}\n{huella}\n{len(app)} archivos de aplicación idénticos al ZIP base y {len(nuevo)} entradas en total.")


if __name__ == "__main__":
    main()
