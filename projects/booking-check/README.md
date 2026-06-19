# Booking Check

Check a set of bookings for one shared resource with Node.js 24 or later.

```sh
node projects/booking-check/check.mjs projects/booking-check/example.json
node --test projects/booking-check/check.test.mjs
```

Each booking needs a unique string ID and start and end times in `YYYY-MM-DDTHH:mmZ` UTC format. The end must follow the start. A booking starting at exactly the previous booking’s end is allowed. The sample returns one conflict, between workshop and repair. Invalid input exits with status 1.

The interval model takes inspiration from [PostgreSQL range types](https://www.postgresql.org/docs/current/rangetypes.html). The CLI and implementation are original.
