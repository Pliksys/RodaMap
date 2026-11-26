# Ideas y mejoras pendientes

Lista viva de peticiones que no tienen fase asignada todavía. Cuando se
implementen, se mueven al roadmap de `ARQUITECTURA.md` o se tachan aquí.

## Visual

- **Ciclista en lugar de flecha en el mapa** (petición del usuario, 26/11/2026).
  **Decidido: con animación de pedaleo, en la fase 3.**
  Sustituir el marcador triangular por un icono de ciclista visto desde arriba o
  en perspectiva, orientado en el sentido de la marcha. Opciones a valorar:
  - SVG estático de ciclista (sencillo, nítido a cualquier tamaño).
  - Animación de pedaleo cuya velocidad siga la cadencia real (sprite o Lottie).
  - Color del maillot configurable en Ajustes.
  Afecta a `apps/mobile/src/components/RiderMarker.tsx`; en 3D (fase 6) sería un modelo.
