# SolarRadio Docker Setup

## Build & Run

1. Ensure Docker and Docker Compose are installed.
2. Copy `.env.example` to `.env` and set required environment variables.
3. Build and run all services:
   ```
   docker compose up --build
   ```

- Client: http://localhost:8080
- API/Socket: proxied via nginx to http://localhost:8080/api and /socket.io
- Server: http://localhost:3001 (optional direct access)
- Postgres: localhost:5432 (default user/pass: solar_radio/solar_radio_pw)

## Stopping

```
docker compose down
```

## Notes

- Environment variables can be set in `.env` or via Compose `environment`.
- Database data persists in `db_data` volume.
- For dev mode, use local Vite/nodemon setup (not included in Compose).
