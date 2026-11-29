# Security policy

PasteReel renders user-supplied code in a browser bundle. Treat it as
untrusted input.

## Reporting

Do not open a public issue for a security vulnerability. Contact the
repository owner privately with reproduction steps and impact.

## Deployment rules

- Keep the local renderer private.
- Set `PASTEREEL_TOKEN` for agent routes.
- Use a container or VM for public multi-user rendering.
- Apply CPU, memory, network, and wall-clock limits.
- Never log OAuth access or refresh tokens.
- Do not commit `.env` files or credentials.
