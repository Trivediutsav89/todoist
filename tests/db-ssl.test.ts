import assert from "node:assert/strict";
import test from "node:test";
import tls from "node:tls";
import { resolveDatabaseSsl } from "../lib/db-ssl";
import { INVALID_TEST_CERT, INVALID_TEST_KEY } from "./fixtures/invalid-cert";

test("localhost without sslmode disables TLS for local development", () => {
  assert.equal(resolveDatabaseSsl(new URL("postgresql://u:p@localhost:5432/db")), false);
  assert.equal(resolveDatabaseSsl(new URL("postgresql://u:p@127.0.0.1:5432/db")), false);
});

test("explicit sslmode=disable disables TLS", () => {
  assert.equal(
    resolveDatabaseSsl(new URL("postgresql://u:p@db.example.com:5432/db?sslmode=disable")),
    false,
  );
});

test("remote Neon-style URL enables CA certificate verification (never rejectUnauthorized:false)", () => {
  const option = resolveDatabaseSsl(
    new URL("postgresql://u:p@ep-example-1.aws.neon.tech/neondb?sslmode=require"),
  );
  assert.equal(typeof option, "object");
  if (typeof option !== "boolean") {
    assert.equal(option.rejectUnauthorized, true);
  }
});

test("custom CA PEM is applied with verification enabled", () => {
  const ca = "-----BEGIN CERTIFICATE-----\\nFAKE\\n-----END CERTIFICATE-----";
  const option = resolveDatabaseSsl(
    new URL("postgresql://u:p@db.example.com/neondb?sslmode=require"),
    { DATABASE_CA_PEM: ca },
  );
  assert.equal(typeof option, "object");
  if (typeof option !== "boolean") {
    assert.equal(option.rejectUnauthorized, true);
    assert.match(option.ca ?? "", /BEGIN CERTIFICATE/);
  }
});

test("controlled invalid certificate is rejected when rejectUnauthorized is true", async () => {
  const server = tls.createServer(
    { cert: INVALID_TEST_CERT, key: INVALID_TEST_KEY },
    (socket) => socket.end(),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const ssl = resolveDatabaseSsl(
      new URL("postgresql://u:p@db.example.com/neondb?sslmode=require"),
    );
    assert.equal(typeof ssl, "object");
    const fail = await new Promise<Error>((resolve) => {
      const socket = tls.connect(
        { host: "127.0.0.1", port, servername: "invalid.local", ...(typeof ssl === "object" ? ssl : {}) },
        () => { socket.destroy(); resolve(new Error("UNEXPECTEDLY_ACCEPTED")); },
      );
      socket.on("error", (err) => { socket.destroy(); resolve(err); });
    });
    assert.notEqual(fail.message, "UNEXPECTEDLY_ACCEPTED");
    assert.match(
      (fail as NodeJS.ErrnoException).code ?? "",
      /UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|CERT_HAS_EXPIRED|DEPTH_ZERO_SELF_SIGNED_CERT/,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
