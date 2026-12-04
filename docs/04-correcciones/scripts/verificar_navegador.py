"""Verificación en un navegador real (Chrome headless con Playwright).

1. Abre cada página de SakuraVoid y registra las violaciones de la
   Content-Security-Policy: si la CSP bloqueara un script legítimo,
   la página dejaría de funcionar.
2. Prueba de XSS almacenado (T-05): intercepta la respuesta de GET /animes
   y la reemplaza por un anime cuyo título y descripción contienen código.
   Si el código se ejecuta, la variable window.__xss cambia.
3. Defensa en profundidad: inyecta directamente en la página un
   <img onerror> (como si el escape hubiera fallado) y comprueba si la CSP
   lo bloquea.

Uso:
    node docs/03-pruebas-seguridad/scripts/servidor-sin-bd.js &
    python3 docs/04-correcciones/scripts/verificar_navegador.py [http://localhost:3000]
"""

import json
import sys

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
PAGINAS = ["login.html", "home.html", "anime.html?id=507f1f77bcf86cd799439011",
           "perfil.html", "favoritos.html", "upload.html"]

USUARIO = {"id": "507f1f77bcf86cd799439099", "name": "Prueba", "email": "prueba@example.com"}

CARGA_XSS = '<img src=x onerror="window.__xss=(window.__xss||0)+1">'
ANIME_MALICIOSO = {
    "_id": "507f1f77bcf86cd799439011",
    "title": CARGA_XSS,
    "description": f"<svg onload=\"window.__xss=(window.__xss||0)+1\"></svg>{CARGA_XSS}",
    "imgUrl": "javascript:window.__xss=(window.__xss||0)+1",
    "uploadedBy": {"_id": "507f1f77bcf86cd799439012", "name": CARGA_XSS},
    "episodes": [],
}


def preparar(contexto):
    # Sesión simulada para que las páginas protegidas no redirijan al login.
    contexto.add_init_script(
        f"sessionStorage.setItem('user', {json.dumps(json.dumps(USUARIO))});"
        "sessionStorage.setItem('token', 'token-de-prueba');"
        "window.__csp = [];"
        "document.addEventListener('securitypolicyviolation', e => "
        "window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline') + ' ' + (e.sample || '')));"
    )

    # Respuestas simuladas de la API con datos maliciosos.
    def api_animes(route):
        cuerpo = [ANIME_MALICIOSO] * 4 if route.request.url.rstrip("/").endswith("/animes") else ANIME_MALICIOSO
        route.fulfill(status=200, content_type="application/json", body=json.dumps(cuerpo))

    contexto.route("**/animes", api_animes)
    contexto.route("**/animes/*", api_animes)
    # Los CDN externos no son necesarios para esta verificación.
    contexto.route("https://**/*", lambda r: r.abort())


def main():
    resultado = {"violaciones_csp": {}, "xss_ejecutado": {}}
    with sync_playwright() as p:
        navegador = p.chromium.launch(channel="chrome", headless=True)
        contexto = navegador.new_context()
        preparar(contexto)

        for pagina in PAGINAS:
            tab = contexto.new_page()
            tab.goto(f"{BASE}/{pagina}", wait_until="load")
            tab.wait_for_timeout(1500)
            violaciones = [v for v in tab.evaluate("window.__csp || []")
                           if "inline" in v or BASE in v]  # se ignoran los CDN abortados
            resultado["violaciones_csp"][pagina] = violaciones
            resultado["xss_ejecutado"][pagina] = tab.evaluate("window.__xss || 0")
            tab.close()

        tab = contexto.new_page()
        tab.goto(f"{BASE}/home.html", wait_until="load")
        tab.evaluate("""document.body.insertAdjacentHTML('beforeend',
            '<img src=x onerror="window.__inyectado=1">')""")
        tab.wait_for_timeout(1000)
        resultado["csp_bloquea_script_inyectado"] = tab.evaluate("window.__inyectado") is None
        tab.close()

        navegador.close()

    print(json.dumps(resultado, indent=2, ensure_ascii=False))
    total_xss = sum(resultado["xss_ejecutado"].values())
    total_csp = sum(len(v) for v in resultado["violaciones_csp"].values())
    print(f"\nScripts maliciosos ejecutados: {total_xss}")
    print(f"Violaciones de CSP en scripts legítimos o propios: {total_csp}")
    print(f"La CSP bloquea un script inyectado directamente: {resultado['csp_bloquea_script_inyectado']}")
    sys.exit(1 if total_xss else 0)


if __name__ == "__main__":
    main()
