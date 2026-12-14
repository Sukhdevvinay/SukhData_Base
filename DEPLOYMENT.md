# AWS and local deployment setup

## Local development

1. Install Docker Desktop.
2. Copy `.env.example` to `.env` and set a long random `JWT_SECRET`.
3. Create a private S3 bucket before testing uploads (see AWS setup below), then set `AWS_S3_BUCKET` and `AWS_REGION`.
4. Run `docker compose up --build`.
5. Open http://localhost and test sign-in, folder creation, upload, download, share link, trash, restore and permanent delete.

MongoDB and Redis are internal Docker services and are not published to the host. The web container serves the built React app and proxies `/api` to Express.

## AWS S3 setup (required before testing new uploads)

Create an S3 bucket in the same region configured by `AWS_REGION`. Keep **Block all public access** enabled and enable default server-side encryption (SSE-S3). Do not make the bucket public.

Configure bucket CORS for the exact browser origin(s) you use. Example for local development; replace the origin for production:

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedOrigins": ["http://localhost"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

Add an S3 lifecycle rule to abort incomplete multipart uploads after 7 days. The backend needs an IAM identity with only the required bucket permissions: `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload`, `s3:ListMultipartUploadParts`, and `s3:ListBucketMultipartUploads` on this bucket/prefix. Attach the role to EC2 in production. For local testing use an AWS profile or environment credentials; never commit keys.

Required backend variables: `AWS_REGION`, `AWS_S3_BUCKET`. The code uses the AWS default credential chain, including EC2 instance roles.

## Redis

Redis runs as a private Compose service. The app uses cache-aside for folder listings with a short TTL and invalidates the user's root listing on upload, folder changes, trash operations and deletion. If Redis is unavailable, requests fall back to MongoDB.

## EC2 deployment (do this only after local checks)

1. Launch a supported Ubuntu EC2 instance and restrict inbound traffic to SSH from your IP and HTTP/HTTPS from the internet. Do not expose MongoDB or Redis.
2. Attach the least-privilege S3 IAM role described above.
3. Install Docker Engine and the Compose plugin.
4. Clone this repository, check out `feature/aws-s3-redis-deployment` after review/merge, create a production `.env` on the instance, and set `CLIENT_ORIGIN` to the final HTTPS domain.
5. Point DNS to the instance and configure TLS (for example, a reverse proxy with Let's Encrypt) before accepting real user traffic.
6. Run `docker compose up -d --build`; verify `/health`, login, S3 upload/download, Redis-backed folder listing and persistence after restart.
7. Back up MongoDB and monitor EC2 disk, memory, logs, S3 usage and costs.

## Existing local files

Existing records default to `storageProvider: "local"` and remain downloadable from the local filesystem. New uploads use S3. Do not delete the old uploads directory or terminate the old host until existing local files have been migrated and verified. Use the included migration utility from the server directory. First run `npm run migrateLocalFilesToS3` for a dry run, then `npm run migrateLocalFilesToS3 -- --apply` after reviewing the output. It uploads each local file, checks the remote object size, and updates the MongoDB record only after verification. It deliberately retains local copies; remove them only after separately backing up and verifying the migration.

## Notes

- Multipart uploads use 10 MiB parts and temporary signed part URLs; S3 CORS must expose `ETag`.
- Signed download URLs expire after five minutes.
- Never commit `.env`, AWS credentials, JWT secrets or production database credentials.
