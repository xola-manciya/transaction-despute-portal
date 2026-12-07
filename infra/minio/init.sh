#!/bin/sh
# Creates the dispute-documents bucket in MinIO on first start.
# Runs as a one-shot init container or manually.

set -e

MINIO_HOST="${MINIO_HOST:-minio:9000}"
BUCKET="${STORAGE_BUCKET:-dispute-documents}"
ACCESS_KEY="${MINIO_ROOT_USER:-minioadmin}"
SECRET_KEY="${MINIO_ROOT_PASSWORD:-minioadmin_secret}"

# Wait for MinIO to be ready
until curl -sf "http://${MINIO_HOST}/minio/health/live"; do
  echo "Waiting for MinIO..."
  sleep 2
done

# Configure mc alias
mc alias set local "http://${MINIO_HOST}" "${ACCESS_KEY}" "${SECRET_KEY}"

# Create bucket if it does not exist
if ! mc ls "local/${BUCKET}" > /dev/null 2>&1; then
  mc mb "local/${BUCKET}"
  mc anonymous set none "local/${BUCKET}"
  echo "Bucket '${BUCKET}' created."
else
  echo "Bucket '${BUCKET}' already exists."
fi
