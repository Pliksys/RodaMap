# Backend de MapRide. Imagen pequeña, usuario sin privilegios (uid 1000).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MAPRIDE_DATA_DIR=/data

WORKDIR /app
COPY pyproject.toml ./
COPY mapride_backend ./mapride_backend
RUN pip install . \
 && useradd --uid 1000 --create-home app \
 && mkdir -p /data && chown app /data

USER 1000
EXPOSE 8080
CMD ["python", "-m", "mapride_backend"]
