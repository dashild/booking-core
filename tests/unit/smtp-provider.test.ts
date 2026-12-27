import assert from "node:assert/strict";
import { createServer, type AddressInfo, type Socket } from "node:net";
import test from "node:test";

import {
  createSmtpEmailProvider,
  resolveSmtpConfig,
} from "../../src/lib/email";

interface CapturedMail {
  from: string;
  to: string;
  raw: string;
}

interface SmtpTestServer {
  port: number;
  mails: CapturedMail[];
  authCommands: string[];
  authenticated: Array<{ user: string; pass: string }>;
  close: () => Promise<void>;
}

async function startSmtpServer(options: {
  requiredAuth?: { user: string; pass: string };
} = {}): Promise<SmtpTestServer> {
  const sockets = new Set<Socket>();
  const mails: CapturedMail[] = [];
  const authCommands: string[] = [];
  const authenticated: Array<{ user: string; pass: string }> = [];

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    socket.write("220 localhost ESMTP BookingCoreTest\r\n");

    let buffer = "";
    let dataMode = false;
    let currentFrom = "";
    let currentTo = "";
    let dataLines: string[] = [];
    let loginStep: "plain" | "username" | "password" | null = null;
    let pendingUsername: string | null = null;

    const send = (line: string) => {
      socket.write(`${line}\r\n`);
    };

    const handleAuthResult = (user: string, pass: string) => {
      const expected = options.requiredAuth;
      if (expected && (user !== expected.user || pass !== expected.pass)) {
        send("535 5.7.8 Authentication failed");
        return;
      }
      authenticated.push({ user, pass });
      send("235 2.7.0 Authentication successful");
    };

    const handleLine = (line: string) => {
      if (dataMode) {
        if (line === ".") {
          dataMode = false;
          mails.push({ from: currentFrom, to: currentTo, raw: dataLines.join("\r\n") });
          dataLines = [];
          send("250 2.0.0 OK queued as <local-test>");
          return;
        }
        dataLines.push(line.startsWith("..") ? line.slice(1) : line);
        return;
      }

      if (loginStep === "plain") {
        const decoded = Buffer.from(line.trim(), "base64").toString("utf8");
        const [, user = "", pass = ""] = decoded.split("\0");
        loginStep = null;
        handleAuthResult(user, pass);
        return;
      }
      if (loginStep === "username") {
        pendingUsername = Buffer.from(line.trim(), "base64").toString("utf8");
        loginStep = "password";
        send("334 UGFzc3dvcmQ6");
        return;
      }
      if (loginStep === "password") {
        const pass = Buffer.from(line.trim(), "base64").toString("utf8");
        const user = pendingUsername ?? "";
        pendingUsername = null;
        loginStep = null;
        handleAuthResult(user, pass);
        return;
      }

      const upper = line.toUpperCase();
      if (upper.startsWith("EHLO")) {
        send("250-localhost");
        send("250-AUTH PLAIN LOGIN");
        send("250-8BITMIME");
        send("250 SIZE 10485760");
        return;
      }
      if (upper.startsWith("HELO")) {
        send("250 localhost");
        return;
      }
      if (upper === "AUTH PLAIN" || upper.startsWith("AUTH PLAIN ")) {
        authCommands.push(line);
        const payload = line.slice("AUTH PLAIN".length).trim();
        if (!payload) {
          loginStep = "plain";
          send("334 ");
          return;
        }
        const decoded = Buffer.from(payload, "base64").toString("utf8");
        const [, user = "", pass = ""] = decoded.split("\0");
        handleAuthResult(user, pass);
        return;
      }
      if (upper === "AUTH LOGIN") {
        authCommands.push(line);
        loginStep = "username";
        send("334 VXNlcm5hbWU6");
        return;
      }
      if (upper.startsWith("MAIL FROM:")) {
        currentFrom = line.slice("MAIL FROM:".length).trim();
        send("250 2.1.0 OK");
        return;
      }
      if (upper.startsWith("RCPT TO:")) {
        currentTo = line.slice("RCPT TO:".length).trim();
        send("250 2.1.5 OK");
        return;
      }
      if (upper === "DATA") {
        send("354 End data with <CR><LF>.<CR><LF>");
        dataMode = true;
        return;
      }
      if (upper === "QUIT") {
        send("221 2.0.0 Bye");
        socket.end();
        return;
      }
      if (upper === "RSET" || upper === "NOOP") {
        send("250 2.0.0 OK");
        return;
      }
      send("250 2.0.0 OK");
    };

    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let index = buffer.indexOf("\r\n");
      while (index !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        handleLine(line);
        index = buffer.indexOf("\r\n");
      }
    });
    socket.on("error", () => undefined);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const port = (server.address() as AddressInfo).port;

  return {
    port,
    mails,
    authCommands,
    authenticated,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test("smtp local: el adaptador real entrega un correo sin autenticación (EHLO/MAIL/RCPT/DATA)", async () => {
  const server = await startSmtpServer();
  try {
    const config = resolveSmtpConfig({
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(server.port),
      SMTP_SECURE: "false",
      SMTP_FROM: "no-reply@example.test",
    });
    assert.ok(config);
    assert.equal(config.secure, false);
    const provider = createSmtpEmailProvider(config);
    const result = await provider.send({
      to: "cliente@example.test",
      subject: "Prueba local SMTP",
      text: "Hola desde el servidor SMTP local",
    });
    assert.equal(result.provider, "smtp");
    assert.ok(result.providerMessageId);
    assert.equal(server.mails.length, 1);
    const mail = server.mails[0]!;
    assert.ok(mail.from.includes("no-reply@example.test"));
    assert.ok(mail.to.includes("cliente@example.test"));
    assert.ok(mail.raw.includes("Prueba local SMTP"));
    assert.ok(mail.raw.includes("Hola desde el servidor SMTP local"));
    assert.equal(server.authCommands.length, 0);
  } finally {
    await server.close();
  }
});

test("smtp local: el adaptador real autentica con SMTP_URL (AUTH PLAIN/LOGIN) y entrega", async () => {
  const server = await startSmtpServer({
    requiredAuth: { user: "usuario", pass: "clave-secreta" },
  });
  try {
    const config = resolveSmtpConfig({
      SMTP_URL: `smtp://usuario:clave-secreta@127.0.0.1:${server.port}`,
      SMTP_SECURE: "false",
      EMAIL_FROM: "no-reply@example.test",
    });
    assert.ok(config);
    assert.equal(config.secure, false);
    assert.deepEqual(config.auth, { user: "usuario", pass: "clave-secreta" });
    const provider = createSmtpEmailProvider(config);
    const result = await provider.send({
      to: "clienta@example.test",
      subject: "Prueba con auth",
      text: "Cuerpo autenticado",
      html: "<p>Cuerpo autenticado</p>",
    });
    assert.equal(result.provider, "smtp");
    assert.ok(server.authCommands.length > 0);
    assert.ok(
      server.authenticated.some(
        (entry) => entry.user === "usuario" && entry.pass === "clave-secreta",
      ),
    );
    assert.equal(server.mails.length, 1);
    const mail = server.mails[0]!;
    assert.ok(mail.to.includes("clienta@example.test"));
    assert.ok(mail.raw.includes("Prueba con auth"));
  } finally {
    await server.close();
  }
});
