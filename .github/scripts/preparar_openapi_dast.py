"""Genera la especificación OpenAPI que usa ZAP en el escaneo activo de la API.

Parte de docs/api/openapi.yaml y:
  - Quita las operaciones destructivas (borrar cuenta, anime o episodio, y
    cambiar contraseña), para que el escaneo no elimine al usuario de prueba
    a mitad del análisis. Esas rutas se verifican en las pruebas de integración.
  - Usa los IDs reales creados por preparar_dast.js como valores de ejemplo,
    para que ZAP ataque recursos que existen.

Uso: python3 preparar_openapi_dast.py docs/api/openapi.yaml zap/openapi-escaneo.json
"""

import json
import os
import sys

import yaml

origen, destino = sys.argv[1], sys.argv[2]
spec = yaml.safe_load(open(origen, encoding="utf-8"))

anime_id = os.environ["DAST_ANIME_ID"]
usuario_id = os.environ["DAST_USUARIO_ID"]

# Operaciones excluidas del escaneo activo
for ruta, metodo in [("/users/delete", "delete"), ("/users/update", "put"),
                     ("/animes/{id}", "delete"), ("/episodes/{id}", "delete")]:
    spec["paths"].get(ruta, {}).pop(metodo, None)
spec["paths"] = {r: ops for r, ops in spec["paths"].items() if any(k != "parameters" for k in ops)}

# IDs reales como ejemplos
spec["components"]["parameters"]["ObjectIdPath"]["schema"]["example"] = anime_id
for ruta in ("/episodes/anime/{animeId}",):
    for parametro in spec["paths"][ruta]["get"]["parameters"]:
        parametro["schema"]["example"] = anime_id
props = spec["paths"]["/episodes"]["post"]["requestBody"]["content"]["multipart/form-data"]["schema"]["properties"]
props["anime"]["example"] = anime_id
spec["paths"]["/users/favoritos"]["patch"]["requestBody"]["content"]["application/json"]["schema"]["properties"]["animeId"]["example"] = anime_id
spec["paths"]["/users/follow"]["patch"]["requestBody"]["content"]["application/json"]["schema"]["properties"]["targetUserId"]["example"] = usuario_id

os.makedirs(os.path.dirname(destino), exist_ok=True)
json.dump(spec, open(destino, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
print(f"Especificación para ZAP: {len(spec['paths'])} rutas -> {destino}")
