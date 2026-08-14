from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


SOURCE = Path(r"C:\Users\migue\Downloads\ChatGPT Image 12 ago 2026, 16_57_03.png")
OUTPUT = Path(r"C:\Users\migue\Desktop\Mi Hipoteca V2 Codex\Iconos-V2-APP")
ICON_WIDTH = 112
ICON_HEIGHT = 120

# Centros aproximados para aislar cada celda. Los límites definitivos se
# detectan individualmente a partir del cuadro de color de cada icono.
X_CENTERS = [110, 252, 395, 537, 678, 818, 958, 1100, 1234, 1366]
Y_CENTERS = [120, 266, 409, 552, 696, 839, 982]

NAMES = [
    [
        "inicio-naranja", "documento-menu-verde", "estadisticas-barras-morado",
        "tendencia-azul", "calculadora-naranja", "cartera-verde", "carpeta-azul",
        "ajustes-morado", "usuario-gris", "notificaciones-naranja",
    ],
    [
        "vivienda-verde", "banco-verde", "ahorro-verde", "porcentaje-verde",
        "calendario-euro-verde", "plazo-verde", "crecimiento-verde",
        "documento-editar-verde", "documento-verde", "tarjeta-verde",
    ],
    [
        "descargar-circulo-verde", "hucha-verde", "pdf-azul", "documento-euro-azul",
        "certificado-azul", "cliente-documento-azul", "seguridad-azul",
        "vivienda-euro-azul", "recibo-azul", "descargar-azul",
    ],
    [
        "subir-azul", "escanear-azul", "editar-morado", "duplicar-morado",
        "eliminar-morado", "compartir-morado", "copiar-morado", "filtro-morado",
        "buscar-morado", "sincronizar-morado",
    ],
    [
        "abrir-externo-morado", "descargar-morado", "exito-verde", "reloj-naranja",
        "error-rojo", "advertencia-naranja", "candado-gris", "actualizar-verde",
        "cargando-azul", "informacion-azul",
    ],
    [
        "bandera-verde", "menos-gris", "calendario-gris", "reloj-gris", "correo-gris",
        "telefono-gris", "ubicacion-gris", "factura-euro-gris", "imprimir-gris",
        "marcador-gris",
    ],
    ["etiqueta-gris", "mas-opciones-gris"],
]


def detect_and_crop_card(source: Image.Image, col: int, row: int) -> Image.Image:
    """Recorta el cuadro real y elimina el fondo blanco exterior."""
    source_array = np.asarray(source, dtype=np.float32)
    center_x = X_CENTERS[col]
    center_y = Y_CENTERS[row]
    half_window = 68
    left = max(0, center_x - half_window)
    top = max(0, center_y - half_window)
    right = min(source.width, center_x + half_window)
    bottom = min(source.height, center_y + half_window)
    candidate = source_array[top:bottom, left:right]

    border = np.concatenate(
        [
            candidate[:5].reshape(-1, 3),
            candidate[-5:].reshape(-1, 3),
            candidate[:, :5].reshape(-1, 3),
            candidate[:, -5:].reshape(-1, 3),
        ]
    )
    background = np.median(border, axis=0)
    distance = np.linalg.norm(candidate - background, axis=2)

    foreground = distance > 5.0
    valid_columns = np.flatnonzero(foreground.sum(axis=0) > 10)
    valid_rows = np.flatnonzero(foreground.sum(axis=1) > 10)
    if len(valid_columns) == 0 or len(valid_rows) == 0:
        raise RuntimeError(f"No se detectó el cuadro de fila {row + 1}, columna {col + 1}")

    x0, x1 = int(valid_columns[0]), int(valid_columns[-1] + 1)
    y0, y1 = int(valid_rows[0]), int(valid_rows[-1] + 1)
    card_rgb = np.clip(candidate[y0:y1, x0:x1], 0, 255).astype(np.uint8)

    # Se mantiene una resolución cercana a la fuente para evitar ampliaciones
    # borrosas. Un enfoque muy leve compensa únicamente el remuestreo final.
    card = Image.fromarray(card_rgb, mode="RGB").resize(
        (ICON_WIDTH, ICON_HEIGHT), Image.Resampling.LANCZOS
    )
    card = card.filter(ImageFilter.UnsharpMask(radius=0.6, percent=90, threshold=2))

    # La transparencia se limita geométricamente a las esquinas; no modifica
    # el fondo de color ni los trazos internos del icono.
    scale = 4
    alpha = Image.new("L", (ICON_WIDTH * scale, ICON_HEIGHT * scale), 0)
    alpha_draw = ImageDraw.Draw(alpha)
    radius = 15 * scale
    alpha_draw.rounded_rectangle(
        (0, 0, ICON_WIDTH * scale - 1, ICON_HEIGHT * scale - 1),
        radius=radius,
        fill=255,
    )
    alpha = alpha.resize((ICON_WIDTH, ICON_HEIGHT), Image.Resampling.LANCZOS)
    card.putalpha(alpha)
    return card


def checkerboard(width: int, height: int, block: int = 8) -> Image.Image:
    preview = Image.new("RGB", (width, height), (224, 224, 224))
    draw = ImageDraw.Draw(preview)
    for y in range(0, height, block):
        for x in range(0, width, block):
            if (x // block + y // block) % 2:
                draw.rectangle((x, y, x + block - 1, y + block - 1), fill=(244, 244, 244))
    return preview


def main() -> None:
    source = Image.open(SOURCE).convert("RGB")
    OUTPUT.mkdir(parents=True, exist_ok=True)

    icons: list[tuple[str, Image.Image]] = []
    index = 1
    for row, names in enumerate(NAMES):
        for col, name in enumerate(names):
            icon = detect_and_crop_card(source, col, row)
            filename = f"{index:02d}-{name}.png"
            icon.save(OUTPUT / filename, format="PNG", optimize=True)
            icons.append((filename, icon))
            index += 1

    # Vista sobre damero para revelar cualquier transparencia o margen residual.
    gap = 12
    cols = 10
    rows = 7
    preview = Image.new(
        "RGB",
        (cols * ICON_WIDTH + (cols + 1) * gap, rows * ICON_HEIGHT + (rows + 1) * gap),
        (190, 190, 190),
    )
    for i, (_, icon) in enumerate(icons):
        row, col = divmod(i, cols)
        position = (gap + col * (ICON_WIDTH + gap), gap + row * (ICON_HEIGHT + gap))
        tile = checkerboard(ICON_WIDTH, ICON_HEIGHT)
        tile.paste(icon, (0, 0), icon)
        preview.paste(tile, position)
    preview.save(OUTPUT / "_vista-previa-62-iconos.png", format="PNG", optimize=True)

    manifest = [
        "Iconos V2 APP",
        "==============",
        f"Fuente: {SOURCE}",
        f"Formato: PNG RGBA transparente, {ICON_WIDTH}x{ICON_HEIGHT} px",
        f"Total: {len(icons)} iconos",
        "",
    ]
    manifest.extend(filename for filename, _ in icons)
    (OUTPUT / "_listado.txt").write_text("\n".join(manifest) + "\n", encoding="utf-8")

    assert len(icons) == 62
    assert all(icon.size == (ICON_WIDTH, ICON_HEIGHT) for _, icon in icons)
    assert all(icon.mode == "RGBA" for _, icon in icons)
    print(f"Creados {len(icons)} iconos en {OUTPUT}")


if __name__ == "__main__":
    main()
