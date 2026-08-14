"""Extrae los iconos individuales de la lámina visual de CraftLab."""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image


ROWS = [
    {
        "y": 101,
        "size": 126,
        "xs": [116, 283, 449, 619, 786, 953, 1120, 1289, 1458, 1624],
        "names": [
            "inicio",
            "resumen",
            "estadisticas",
            "evolucion",
            "simulador",
            "gastos",
            "documentos",
            "configuracion",
            "perfil",
            "avisos",
        ],
    },
    {
        "y": 257,
        "size": 112,
        "xs": [109, 264, 417, 559, 696, 836, 976, 1115, 1254, 1392, 1530, 1667],
        "names": [
            "vivienda",
            "banco",
            "capital",
            "intereses",
            "cuota",
            "plazo",
            "euribor",
            "escritura",
            "contrato",
            "pago",
            "amortizacion",
            "ahorro",
        ],
    },
    {
        "y": 402,
        "size": 118,
        "xs": [115, 286, 460, 633, 801, 966, 1132, 1300, 1471, 1639],
        "names": [
            "pdf",
            "factura",
            "contrato-documento",
            "nomina",
            "seguro",
            "ibi",
            "recibo",
            "descargar",
            "subir",
            "escanear",
        ],
    },
    {
        "y": 536,
        "size": 116,
        "xs": [115, 286, 460, 633, 801, 966, 1133, 1301, 1472, 1637],
        "names": [
            "editar",
            "duplicar",
            "eliminar",
            "compartir",
            "copiar",
            "filtrar",
            "buscar",
            "actualizar",
            "exportar",
            "importar",
        ],
    },
    {
        "y": 665,
        "size": 112,
        "xs": [115, 284, 460, 633, 801, 966, 1132, 1300, 1471, 1636],
        "names": [
            "correcto",
            "pendiente",
            "error",
            "advertencia",
            "bloqueado",
            "sincronizado",
            "en-progreso",
            "info",
            "finalizado",
            "no-disponible",
        ],
    },
    {
        "y": 790,
        "size": 110,
        "xs": [114, 283, 458, 631, 800, 966, 1132, 1300, 1471, 1635],
        "names": [
            "calendario",
            "reloj",
            "correo",
            "telefono",
            "ubicacion",
            "calculadora",
            "impresora",
            "marcador",
            "etiqueta",
            "mas",
        ],
    },
]


def extract(source: Path, destination: Path) -> int:
    sheet = Image.open(source).convert("RGB")
    if sheet.size != (1774, 887):
        raise ValueError(f"Tamaño de lámina inesperado: {sheet.size}")

    destination.mkdir(parents=True, exist_ok=True)
    count = 0
    for row in ROWS:
        half = row["size"] // 2
        for center_x, name in zip(row["xs"], row["names"], strict=True):
            crop = sheet.crop(
                (
                    center_x - half,
                    row["y"] - half,
                    center_x + half,
                    row["y"] + half,
                )
            )
            icon = crop.convert("RGBA")
            icon = icon.resize((256, 256), Image.Resampling.LANCZOS)
            output = destination / f"{name}.png"
            temporary = destination / f".{name}.new"
            icon.save(temporary, format="PNG", optimize=True)
            temporary.replace(output)
            count += 1
    return count


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    count = extract(args.source, args.destination)
    print(f"Iconos extraídos: {count}")


if __name__ == "__main__":
    main()
