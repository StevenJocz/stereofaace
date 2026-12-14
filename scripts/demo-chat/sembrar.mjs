/**
 * Conversaciones de muestra en las salas, para enseñar cómo funciona el chat. Se puede deshacer por completo.
 *
 *   node sembrar.mjs equipo                 escribe equipo.json con las cuentas registradas y sus rangos propuestos
 *   node sembrar.mjs aplicar [--confirmar]  nombra el equipo y publica conversaciones.json (sin --confirmar, solo informa)
 *   node sembrar.mjs repetir [--confirmar]  cada visitante la ve aparecer de a un mensaje a ritmo de charla (--minutos N para fijar la duración)
 *   node sembrar.mjs borrar  [--confirmar]  quita exactamente lo que se publicó y devuelve los rangos y nombres anteriores
 *
 * Usa DATABASE_URL. Los archivos se leen de la carpeta actual. No guarda ni muestra correos.
 */
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import pg from "pg";

const MARK = "chat.demo";
const RANKS = { jefe: "boss", mod: "moderator", mod2: "moderator", alt: "speaker", alt2: "speaker" };
/** Nombres para las cuentas que se llaman «prueba», «test» o «demo». Se pueden cambiar en equipo.json. */
const NAMES = ["Marcela Ríos", "Julián Herrera", "Paola Medina", "Ricardo Salazar", "Natalia Cárdenas", "Sergio Quintero", "Alejandra Mora", "Óscar Pineda", "Carolina Vélez", "Hernán Castaño", "Liliana Duarte", "Mauricio Peña", "Verónica Lozano", "Fabián Arango", "Adriana Bernal"];
const FAKE = /prueba|test|demo/i;
const handle = (name) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

const [command, ...flags] = process.argv.slice(2);
const confirm = flags.includes("--confirmar");
const minutes = flags.includes("--minutos") ? Number(flags[flags.indexOf("--minutos") + 1]) : null;
const REPLAY = "chat.replay";

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

/** Cuentas de oyentes con Space activo: las únicas que pueden aparecer. El equipo de la web no entra. */
async function accounts() {
  const { rows } = await db.query(
    `select u.id, p.username, p.display_name as name, p.badge_verified_at is not null as verified
       from users u join space_profiles p on p.user_id = u.id
      where u.role = 'oyente' and p.status <> 'disabled'
      order by u.created_at, p.username`,
  );
  return rows;
}

async function team() {
  const people = await accounts();
  if (people.length === 0) throw new Error("No hay cuentas registradas con Space.");
  const rooms = ["general", "electronica", "indie"];
  const sala = Object.fromEntries(rooms.map((room) => [room, {}]));
  // Un puesto cada vez en las tres salas: con pocas cuentas cada quien repite en otra sala, nunca dos veces en la misma.
  ["jefe", "mod", "alt", "mod2", "alt2"].forEach((slot, s) => {
    rooms.forEach((room, i) => {
      const start = s * rooms.length + i;
      const free = people.map((_, k) => people[(start + k) % people.length]).find((p) => !Object.values(sala[room]).includes(p.username));
      if (free) sala[room][slot] = free.username;
    });
  });
  const free = [...NAMES];
  const usuarios = people.map((p) => ({ usuario: p.username, nombre: FAKE.test(`${p.username} ${p.name}`) ? (free.shift() ?? p.name) : p.name }));
  writeFileSync("equipo.json", JSON.stringify({ usuarios, salas: sala }, null, 2) + "\n");
  console.log(`equipo.json: ${people.length} cuentas. Revísalo y cambia los rangos si quieres antes de «aplicar».`);
}

async function apply() {
  if (!existsSync("equipo.json")) throw new Error("Falta equipo.json: ejecuta primero «equipo».");
  const chats = JSON.parse(readFileSync("conversaciones.json", "utf8"));
  const { usuarios, salas } = JSON.parse(readFileSync("equipo.json", "utf8"));
  const done = await db.query("select 1 from site_settings where key = $1", [MARK]);
  if (done.rowCount) throw new Error("Ya hay conversaciones de muestra puestas. Ejecuta «borrar --confirmar» antes de repetir.");
  const byName = new Map((await accounts()).map((p) => [p.username, p]));

  const ranked = new Set(Object.values(salas).flatMap((s) => Object.values(s)));
  const extra = {};
  [...byName.values()].filter((p) => !ranked.has(p.username)).forEach((p, i) => {
    const slug = Object.keys(chats)[i % Object.keys(chats).length];
    (extra[slug] ??= []).push(p);
  });

  await db.query("begin");
  const record = { messages: [], roles: [], names: [] };
  // Nombre visible (y @usuario, si delata que es de prueba) según equipo.json; «borrar» los devuelve.
  for (const { usuario, nombre } of usuarios) {
    const person = byName.get(usuario);
    if (!person || nombre === person.name) continue;
    const username = FAKE.test(person.username) ? handle(nombre) : person.username;
    record.names.push({ user: person.id, username: person.username, name: person.name });
    await db.query("update space_profiles set display_name = $2, username = $3 where user_id = $1", [person.id, nombre, username]);
    person.name = nombre;
  }
  for (const [slug, chat] of Object.entries(chats)) {
    const room = (await db.query("select id from conversations where slug = $1 and kind = 'room' and archived_at is null", [slug])).rows[0];
    if (!room) {
      console.log(`Sala «${slug}» no existe: se omite.`);
      continue;
    }
    const staff = {};
    for (const [slot, username] of Object.entries(salas[slug] ?? {})) {
      const person = byName.get(username);
      if (!person) throw new Error(`«${username}» no es una cuenta registrada.`);
      staff[slot] = person;
      const before = (await db.query("select role from room_members where conversation_id = $1 and user_id = $2", [room.id, person.id])).rows[0];
      record.roles.push({ room: room.id, user: person.id, role: before?.role ?? null });
      await db.query(
        "insert into room_members (conversation_id, user_id, role) values ($1, $2, $3) on conflict (conversation_id, user_id) do update set role = excluded.role",
        [room.id, person.id, RANKS[slot]],
      );
    }
    const lines = chat.mensajes.filter(([who]) => who.startsWith("g") || staff[who]);
    // Repartidos en la última media hora larga, con pausas irregulares; el último, hace un minuto.
    let at = Date.now() - 60_000 - lines.length * 70_000;
    for (const [i, [who, body]] of lines.entries()) {
      at += 45_000 + ((i * 37) % 50) * 1000;
      const person = staff[who];
      const nickname = person ? person.name : chat.invitados[Number(who.slice(1)) - 1];
      // Invitados con el mismo formato que uno real («g» + 32 hex) para que se vean como invitados.
      const clientId = person ? `u${person.id.replaceAll("-", "")}` : `g${createHash("sha256").update(`demo:${slug}:${who}`).digest("hex").slice(0, 32)}`;
      const id = randomUUID();
      await db.query(
        "insert into messages (id, conversation_id, author_id, client_id, nickname, verified, author_role, kind, body, created_at) values ($1,$2,$3,$4,$5,$6,$7,'message',$8,$9)",
        [id, room.id, person?.id ?? null, clientId, nickname, person?.verified ?? false, person ? RANKS[who] : null, body, new Date(at)],
      );
      record.messages.push(id);
    }
    // Cuentas sin rango en ninguna sala: también saludan, para que aparezcan todas.
    for (const [i, person] of (extra[slug] ?? []).entries()) {
      at += 1000;
      const id = randomUUID();
      await db.query(
        "insert into messages (id, conversation_id, author_id, client_id, nickname, verified, kind, body, created_at) values ($1,$2,$3,$4,$5,$6,'message',$7,$8)",
        [id, room.id, person.id, `u${person.id.replaceAll("-", "")}`, person.name, person.verified, chat.saludos[i % chat.saludos.length], new Date(Math.min(at, Date.now()))],
      );
      record.messages.push(id);
    }
    console.log(`${slug}: ${lines.length + (extra[slug]?.length ?? 0)} mensajes; equipo: ${Object.entries(staff).map(([s, p]) => `${s}=${p.username}`).join(", ") || "ninguno"}`);
  }
  await db.query("insert into site_settings (key, value) values ($1, $2)", [MARK, JSON.stringify(record)]);
  await db.query(confirm ? "commit" : "rollback");
  console.log(confirm ? "Publicado." : "Ensayo: no se guardó nada. Repite con --confirmar.");
}

/** No crea mensajes ni toca cuentas: guarda el guion y la web lo reproduce en el navegador de cada visitante. */
async function replay() {
  if (!existsSync("equipo.json")) throw new Error("Falta equipo.json: ejecuta primero «equipo».");
  if (minutes !== null && !(minutes > 0)) throw new Error("--minutos debe ser un número mayor que cero.");
  if ((await db.query("select 1 from site_settings where key = $1", [MARK])).rowCount) throw new Error("Hay conversaciones puestas con «aplicar»: ejecuta antes «borrar --confirmar».");
  const chats = JSON.parse(readFileSync("conversaciones.json", "utf8"));
  const { usuarios, salas } = JSON.parse(readFileSync("equipo.json", "utf8"));
  const names = new Map(usuarios.map((u) => [u.usuario, u.nombre]));
  const photos = new Map(
    (await db.query("select p.username, a.storage_key as key from space_profiles p join space_assets a on a.id = p.avatar_asset_id and a.status = 'ok' where p.status = 'published'")).rows.map((r) => [r.username, `/s/${r.key}?mini`]),
  );
  const rooms = {};
  for (const [slug, chat] of Object.entries(chats)) {
    const room = (await db.query("select id from conversations where slug = $1 and kind = 'room' and archived_at is null", [slug])).rows[0];
    if (!room) continue;
    const staff = salas[slug] ?? {};
    const lines = chat.mensajes
      .filter(([who]) => who.startsWith("g") || staff[who])
      .map(([who, body]) => ({ nickname: staff[who] ? names.get(staff[who]) : chat.invitados[Number(who.slice(1)) - 1], body, role: staff[who] ? RANKS[who] : null, guest: !staff[who], avatarUrl: photos.get(staff[who]) ?? null }));
    // El primero a los pocos segundos; cada respuesta tarda lo que se tarda en escribirla, con algo de azar.
    let at = 3;
    const gaps = lines.map((line, i) => (i === 0 ? 0 : 9 + line.body.length / 8 + Math.random() * 10));
    const stretch = minutes === null ? 1 : (minutes * 60 - 3) / gaps.reduce((sum, gap) => sum + gap, 0);
    rooms[room.id] = lines.map((line, i) => ({ at: Math.round((at += gaps[i] * stretch)), ...line }));
    console.log(`${slug}: ${lines.length} mensajes en ${Math.round(at / 60)} minutos.`);
  }
  if (!confirm) return console.log("Ensayo: no se guardó nada. Repite con --confirmar.");
  await db.query("insert into site_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value, updated_at = now()", [REPLAY, JSON.stringify({ version: String(Date.now()), rooms })]);
  console.log("Activada.");
}

async function remove() {
  if ((await db.query("select 1 from site_settings where key = $1", [REPLAY])).rowCount) {
    if (confirm) await db.query("delete from site_settings where key = $1", [REPLAY]);
    console.log(confirm ? "Reproducción desactivada." : "Se desactivaría la reproducción. Repite con --confirmar.");
  }
  const saved = (await db.query("select value from site_settings where key = $1", [MARK])).rows[0]?.value;
  if (!saved) return console.log("No hay conversaciones de muestra que borrar.");
  await db.query("begin");
  const gone = await db.query("delete from messages where id = any($1::uuid[])", [saved.messages]);
  for (const r of saved.roles) await db.query("update room_members set role = $3 where conversation_id = $1 and user_id = $2", [r.room, r.user, r.role]);
  for (const n of saved.names ?? []) await db.query("update space_profiles set username = $2, display_name = $3 where user_id = $1", [n.user, n.username, n.name]);
  await db.query("delete from site_settings where key = $1", [MARK]);
  await db.query(confirm ? "commit" : "rollback");
  console.log(`${gone.rowCount} mensajes y ${saved.roles.length} rangos ${confirm ? "revertidos." : "se revertirían. Repite con --confirmar."}`);
}

const commands = { equipo: team, aplicar: apply, repetir: replay, borrar: remove };
try {
  if (!commands[command]) throw new Error("Uso: node sembrar.mjs equipo | aplicar [--confirmar] | repetir [--confirmar] [--minutos N] | borrar [--confirmar]");
  await commands[command]();
} catch (error) {
  await db.query("rollback").catch(() => undefined);
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
