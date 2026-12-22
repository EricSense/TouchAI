import { ACTORS, DEVICES, HOME, OBJECT_ID, zoneCenter } from "@/lib/tap/catalog";
import type { DeviceId } from "@/lib/tap/types";
import { query } from "./db";
import { devAuthEnabled, devPassword } from "./env";
import { hashPassword } from "./password";

export const ORG_ID = "11111111-1111-4111-8111-111111111111";

export const DEV_USERS = {
  operator: {
    id: "22222222-2222-4222-8222-222222222221",
    email: "operator@touchai.local",
    name: "Warehouse operator",
    role: "operator",
  },
  approver: {
    id: "22222222-2222-4222-8222-222222222222",
    email: "approver@touchai.local",
    name: "Cell approver",
    role: "approver",
  },
  admin: {
    id: "22222222-2222-4222-8222-222222222223",
    email: "admin@touchai.local",
    name: "Sandbox admin",
    role: "admin",
  },
  viewer: {
    id: "22222222-2222-4222-8222-222222222224",
    email: "viewer@touchai.local",
    name: "Audit viewer",
    role: "viewer",
  },
} as const;

export async function seedCatalog(): Promise<void> {
  await query(
    `insert into organizations (id, name)
     values ($1, $2)
     on conflict (id) do nothing`,
    [ORG_ID, "Northline Logistics"],
  );

  for (const actor of Object.values(ACTORS)) {
    await query(
      `insert into actors (id, organization_id, name, organization_name)
       values ($1, $2, $3, $4)
       on conflict (id) do nothing`,
      [actor.id, ORG_ID, actor.name, actor.organization],
    );
    for (const scope of actor.scopes) {
      await query(
        `insert into actor_scopes (actor_id, action_name)
         values ($1, $2)
         on conflict do nothing`,
        [actor.id, scope],
      );
    }
    for (const deviceId of actor.devices) {
      await query(
        `insert into actor_devices (actor_id, device_id)
         values ($1, $2)
         on conflict do nothing`,
        [actor.id, deviceId],
      );
    }
  }

  for (const device of Object.values(DEVICES)) {
    await query(
      `insert into devices (id, organization_id, name, manufacturer, dialect, cell, kind)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (id) do nothing`,
      [
        device.id,
        ORG_ID,
        device.name,
        device.manufacturer,
        device.dialect,
        device.cell,
        device.kind,
      ],
    );
    for (const capability of device.capabilities) {
      await query(
        `insert into device_capabilities (device_id, action_name, summary)
         values ($1, $2, $3)
         on conflict do nothing`,
        [device.id, capability.name, capability.summary],
      );
    }
    await seedDeviceState(device.id);
  }
}

export async function seedDeviceState(deviceId: DeviceId): Promise<void> {
  const staging = zoneCenter("staging");
  await query(
    `insert into device_states (
       device_id, object_id, object_zone, object_x, object_y, held,
       effector_x, effector_y, gripper, estop, ready
     ) values ($1, $2, 'staging', $3, $4, false, $5, $6, 'open', false, true)
     on conflict (device_id) do nothing`,
    [deviceId, OBJECT_ID, staging.x, staging.y, HOME.x, HOME.y],
  );
}

export async function resetDeviceState(deviceId: DeviceId): Promise<void> {
  const staging = zoneCenter("staging");
  await query(
    `update device_states set
       object_id = $2,
       object_zone = 'staging',
       object_x = $3,
       object_y = $4,
       held = false,
       effector_x = $5,
       effector_y = $6,
       gripper = 'open',
       estop = false,
       ready = true,
       updated_at = now()
     where device_id = $1`,
    [deviceId, OBJECT_ID, staging.x, staging.y, HOME.x, HOME.y],
  );
}

export async function seedDevUsers(): Promise<void> {
  if (!devAuthEnabled()) return;
  const password = devPassword();
  if (!password) {
    throw new Error("TAP_DEV_PASSWORD is required when TAP_DEV_AUTH=1.");
  }
  const passwordHash = await hashPassword(password);

  for (const user of Object.values(DEV_USERS)) {
    await query(
      `insert into profiles (id, email, display_name, password_hash)
       values ($1, $2, $3, $4)
       on conflict (id) do update set
         email = excluded.email,
         display_name = excluded.display_name,
         password_hash = excluded.password_hash`,
      [user.id, user.email, user.name, passwordHash],
    );
    await query(
      `insert into memberships (organization_id, user_id, role)
       values ($1, $2, $3)
       on conflict (organization_id, user_id) do update set role = excluded.role`,
      [ORG_ID, user.id, user.role],
    );
    if (user.role === "operator" || user.role === "admin") {
      await query(
        `insert into actor_grants (actor_id, user_id)
         values ('agent.warehouse', $1)
         on conflict do nothing`,
        [user.id],
      );
    }
  }
}

export async function ensureSeeded(): Promise<void> {
  await seedCatalog();
  await seedDevUsers();
}
