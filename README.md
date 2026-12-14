# Cloud Drive

A full-stack cloud file manager built with React, Express, MongoDB and AWS S3.

## Features

- JWT authentication using HTTP-only cookies.
- Nested folders using a parent-reference hierarchy.
- File upload using browser-to-S3 multipart transfer and short-lived pre-signed URLs.
- Private S3 objects with temporary signed downloads.
- User and public-link sharing.
- Trash, restore and permanent deletion.
- Storage quota tracking.
- Redis cache-aside for root folder listings, with a short TTL and mutation invalidation.
- Docker Compose deployment with Nginx, Express, MongoDB and Redis.

## Run locally with Docker

1. Install Docker Desktop.
2. Copy `.env.example` to `.env`.
3. Set a strong `JWT_SECRET`.
4. Create a private S3 bucket, configure its CORS to expose `ETag`, and set `AWS_REGION` and `AWS_S3_BUCKET` in `.env`.
5. Run `docker compose up --build`.
6. Open http://localhost.

MongoDB and Redis are private to the Docker network. Only the Nginx frontend is published.

## Run without Docker

- Backend: `cd server && npm install && npm run dev`
- Frontend: `cd client && npm ci && npm run dev`

Set the backend environment variables from `.env.example` (and configure `CLIENT_ORIGIN=http://localhost:5173` for the Vite dev server). A running MongoDB and Redis are needed. AWS credentials should come from the AWS default credential chain or local AWS profile.

## Existing local file migration

Existing file records remain marked as local and can still be downloaded from the old local storage path. New uploads use S3.

From the server directory, run `npm run migrateLocalFilesToS3` for a dry run. After checking the output and configuring AWS, run `npm run migrateLocalFilesToS3 -- --apply`. The migration checks each local file's size against the uploaded S3 object before changing the MongoDB record. It does not delete local copies.

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for S3 bucket CORS and IAM permissions, Redis behavior, EC2 deployment and migration instructions.
