import assert from "node:assert/strict";
import test from "node:test";

import {
  DEMO_RESET_HOURS,
  getDemoAdminCredentials,
  isDemoMode,
  requireDemoAdminCredentials,
} from "../../src/lib/demo";

test("la configuración de demo exige DEMO_MODE y credenciales válidas", () => {
  const previous = {
    mode: process.env.DEMO_MODE,
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
  };
  try {
    delete process.env.DEMO_MODE;
    delete process.env.DEMO_ADMIN_EMAIL;
    delete process.env.DEMO_ADMIN_PASSWORD;
    assert.equal(isDemoMode(), false);
    assert.equal(getDemoAdminCredentials(), null);
    assert.throws(() => requireDemoAdminCredentials(), /DEMO_MODE/);

    process.env.DEMO_MODE = "true";
    assert.equal(isDemoMode(), true);
    assert.equal(DEMO_RESET_HOURS, 6);
    assert.equal(getDemoAdminCredentials(), null);
    assert.throws(() => requireDemoAdminCredentials(), /DEMO_ADMIN_EMAIL/);

    process.env.DEMO_ADMIN_EMAIL = " Demo@NorteBarberia.test ";
    process.env.DEMO_ADMIN_PASSWORD = "corta";
    assert.equal(getDemoAdminCredentials(), null);

    process.env.DEMO_ADMIN_PASSWORD = "Demo-Panel-2026!";
    assert.deepEqual(getDemoAdminCredentials(), {
      email: "demo@nortebarberia.test",
      password: "Demo-Panel-2026!",
    });
    assert.deepEqual(requireDemoAdminCredentials(), {
      email: "demo@nortebarberia.test",
      password: "Demo-Panel-2026!",
    });
  } finally {
    for (const [key, value] of [
      ["DEMO_MODE", previous.mode],
      ["DEMO_ADMIN_EMAIL", previous.email],
      ["DEMO_ADMIN_PASSWORD", previous.password],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
