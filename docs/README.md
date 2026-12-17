# Forja — índice de documentación

Empieza por acá si no sabés dónde está algo.

| Quiero… | Leé |
| --- | --- |
| Ver qué trae cada build | [../CHANGELOG.md](../CHANGELOG.md) |
| Saber el estado real del proyecto y qué está pendiente | [roadmap.md](roadmap.md) |
| Escribir o tocar una pantalla sin romper el estándar | [ui-standard.md](ui-standard.md) |
| Construir, firmar o subir un APK | [release-runbook.md](release-runbook.md) |
| Ver los hallazgos de las auditorías (seguridad, arquitectura, dead code, calidad) | [audits/00-consolidated.md](audits/00-consolidated.md) |
| Entender las decisiones tomadas sobre openGym (referencia, no base) | [reference/opengym-guide.md](reference/opengym-guide.md) |
| La marca (ícono, colores, tipografías) | [brand-guidelines.md](brand-guidelines.md) y [brand/](brand/) |

## Notas de trabajo

- Las tareas en curso viven en `odd/tasks/` — cada documento tiene `Specs`, `Tasks` y un `Log`
  con la evidencia y la fecha de lo medido.
- La memoria de continuidad entre sesiones está en Engram (proyecto `forja`).

## Verificación

```bash
npm run verify        # tsc --noEmit + jest
npm run typecheck     # solo tipos
npm test              # solo la suite
```

El baseline en `main` es **90 suites / 739 tests** (con `ANDROID_HOME` puesto los 4 casos de
`check-signing.sh --apk` corren y pasan; sin el SDK se saltan con aviso).

La CI de GitHub Actions (`.github/workflows/ci.yml`) corre exactamente `npm ci`, `npm run
typecheck` y `npm test -- --ci` en cada push y PR a `main`.
