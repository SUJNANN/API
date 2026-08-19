# Dog Breeds API

A dependency-free Node.js API that uses [Dog API v2](https://dogapi.dog/docs/api-v2).

## Run

```powershell
node src/server.js
```

The server starts on port `3000`. Set `PORT` to use another port.

## Endpoints

### `GET /api/breeds`

Returns all breeds from Dog API v2. Optional filters are applied locally because the upstream API does not expose life or weight filters.

| Query parameter | Type | Meaning |
| --- | --- | --- |
| `life` | non-negative number | Return breeds whose lifespan range includes this number of years. |
| `weight` | non-negative number | Return breeds whose male or female weight range includes this number (in the source API's weight unit). |

Examples:

```text
GET /api/breeds
GET /api/breeds?life=12
GET /api/breeds?weight=25
GET /api/breeds?life=12&weight=25
```

### `GET /api/breeds/:id`

Returns a single breed by its Dog API UUID.

```text
GET /api/breeds/036feed0-da8a-42c9-ab9a-57449b530b13
```

### `GET /health`

Returns `{ "status": "ok" }`.

## Test

```powershell
node --test
```
