# Ideas y mejoras pendientes

Lista viva de peticiones que no tienen fase asignada todavía. Cuando se
implementen, se mueven al roadmap de `ARQUITECTURA.md` o se tachan aquí.

## Visual

- **Ciclista en lugar de flecha en el mapa** (petición del usuario, 26/11/2026).
  ✅ **Hecho en la fase 3 (parte 4)**: ciclista visto desde atrás con piernas que pedalean
  a la cadencia real y color de maillot configurable en Ajustes.
  Sustituir el marcador triangular por un icono de ciclista visto desde arriba o
  en perspectiva, orientado en el sentido de la marcha. Opciones a valorar:
  - SVG estático de ciclista (sencillo, nítido a cualquier tamaño).
  - Animación de pedaleo cuya velocidad siga la cadencia real (sprite o Lottie).
  - Color del maillot configurable en Ajustes.
  Afecta a `apps/mobile/src/components/RiderMarker.tsx`; en 3D (fase 6) sería un modelo.

## Fase 4 (Garmin) — en pausa hasta que la infraestructura esté lista

Decisiones tomadas:

- **Dónde**: clúster k8s propio (3 mini PC con Ubuntu Server) y un Synology.
- **Acceso desde fuera**: Tailscale con el **operador de Tailscale** (el servicio
  aparece en la tailnet con nombre propio y HTTPS).
- **Disco** para la sesión de Garmin: StorageClass del Synology (NFS/iSCSI).
- **Garmin**: cuenta sin verificación en dos pasos (soportar MFA igualmente).
- Pendiente de confirmar al retomar: si Argo CD ya está instalado.
