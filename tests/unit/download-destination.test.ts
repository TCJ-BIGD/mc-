import assert from "node:assert/strict";
import { test } from "node:test";
import { OtherResourceType } from "@/enums/resource";
import {
  type StringStore,
  canConfirm,
  destinationForConfirm,
  readStored,
  storageKey,
  writeStored,
} from "@/utils/download-destination";

const makeStore = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  const calls: { op: string; key: string; value?: string }[] = [];
  const store: StringStore = {
    getItem: (k) => {
      calls.push({ op: "get", key: k });
      return data.get(k) ?? null;
    },
    setItem: (k, v) => {
      calls.push({ op: "set", key: k, value: v });
      data.set(k, v);
    },
    removeItem: (k) => {
      calls.push({ op: "remove", key: k });
      data.delete(k);
    },
  };
  return { store, data, calls };
};

const throwingStore = (): StringStore => ({
  getItem: () => {
    throw new Error("storage blocked");
  },
  setItem: () => {
    throw new Error("storage blocked");
  },
  removeItem: () => {
    throw new Error("storage blocked");
  },
});

// --- storage key ------------------------------------------------------------

test("storage key is scoped per resource type", () => {
  assert.equal(storageKey(OtherResourceType.Mod), "sdcl.downloadDest.mod");
  assert.equal(
    storageKey(OtherResourceType.ResourcePack),
    "sdcl.downloadDest.resourcepack"
  );
  assert.notEqual(
    storageKey(OtherResourceType.Mod),
    storageKey(OtherResourceType.ModPack)
  );
});

// --- reading a remembered choice --------------------------------------------

test("readStored returns null when nothing was remembered", () => {
  const { store } = makeStore();
  assert.equal(readStored(OtherResourceType.Mod, store), null);
});

test("readStored round-trips an instance choice", () => {
  const { store } = makeStore({
    "sdcl.downloadDest.mod": JSON.stringify({
      kind: "instance",
      id: "inst-1",
      path: "C:/games/.minecraft/mods",
    }),
  });
  assert.deepEqual(readStored(OtherResourceType.Mod, store), {
    kind: "instance",
    id: "inst-1",
    path: "C:/games/.minecraft/mods",
  });
});

test("readStored survives corrupted JSON and a blocked store", () => {
  const { store: corrupt } = makeStore({ "sdcl.downloadDest.mod": "{oops" });
  assert.equal(readStored(OtherResourceType.Mod, corrupt), null);
  assert.equal(readStored(OtherResourceType.Mod, throwingStore()), null);
});

test("readStored is safe with no storage at all (SSR / unit test)", () => {
  assert.equal(readStored(OtherResourceType.Mod, null), null);
});

// --- writing a remembered choice --------------------------------------------

test("writeStored persists the choice under the type-scoped key", () => {
  const { store, data, calls } = makeStore();
  writeStored(
    OtherResourceType.Mod,
    { kind: "custom", path: "D:/mods" },
    store
  );
  assert.deepEqual(calls, [
    {
      op: "set",
      key: "sdcl.downloadDest.mod",
      value: JSON.stringify({ kind: "custom", path: "D:/mods" }),
    },
  ]);
  assert.deepEqual(readStored(OtherResourceType.Mod, store), {
    kind: "custom",
    path: "D:/mods",
  });
  assert.equal(data.size, 1);
});

test("writeStored(null) forgets the choice", () => {
  const { store, data, calls } = makeStore({
    "sdcl.downloadDest.mod": "{}",
  });
  writeStored(OtherResourceType.Mod, null, store);
  assert.deepEqual(calls, [{ op: "remove", key: "sdcl.downloadDest.mod" }]);
  assert.equal(data.has("sdcl.downloadDest.mod"), false);
});

test("writeStored never throws when storage is unavailable", () => {
  assert.doesNotThrow(() =>
    writeStored(
      OtherResourceType.Mod,
      { kind: "custom", path: "D:/mods" },
      throwingStore()
    )
  );
  assert.doesNotThrow(() =>
    writeStored(
      OtherResourceType.Mod,
      { kind: "custom", path: "D:/mods" },
      null
    )
  );
});

// --- confirm button gating ---------------------------------------------------

test("canConfirm waits for a resolved instance subdir", () => {
  assert.equal(canConfirm("instance", "", null, ""), false);
  assert.equal(canConfirm("instance", "inst-1", null, ""), false);
  assert.equal(canConfirm("instance", "", null, "D:/mods"), false);
  assert.equal(canConfirm("instance", "inst-1", "C:/game/mods", ""), true);
});

test("canConfirm only needs a directory in custom mode", () => {
  assert.equal(canConfirm("custom", "", null, ""), false);
  assert.equal(canConfirm("custom", "", null, "D:/mods"), true);
});

// --- confirmation decision --------------------------------------------------

test("instance confirm remembers the id and resolved subdir", () => {
  const decision = destinationForConfirm(
    "instance",
    "inst-1",
    "C:/game/mods",
    "",
    true,
    OtherResourceType.Mod
  );
  assert.deepEqual(decision, {
    dir: "C:/game/mods",
    stored: { kind: "instance", id: "inst-1", path: "C:/game/mods" },
    trackModLibrary: false,
  });
});

test("custom mod folder is registered with the mod library", () => {
  const decision = destinationForConfirm(
    "custom",
    "",
    null,
    "D:/mods",
    true,
    OtherResourceType.Mod
  );
  assert.equal(decision?.dir, "D:/mods");
  assert.equal(decision?.trackModLibrary, true);
  assert.equal(decision?.stored?.kind, "custom");
  assert.equal(decision?.stored?.path, "D:/mods");
  assert.equal(
    decision?.stored?.id,
    undefined,
    "custom choices carry no instance id"
  );
});

test("non-mod custom folders are not registered", () => {
  const decision = destinationForConfirm(
    "custom",
    "",
    null,
    "D:/packs",
    true,
    OtherResourceType.ResourcePack
  );
  assert.equal(decision?.trackModLibrary, false);
});

test("unchecking remember clears the stored choice", () => {
  const decision = destinationForConfirm(
    "custom",
    "",
    null,
    "D:/mods",
    false,
    OtherResourceType.Mod
  );
  assert.equal(decision?.stored, null);
  assert.equal(
    decision?.trackModLibrary,
    true,
    "tracking is independent of remembering"
  );
});

test("confirm with no resolved directory is a no-op", () => {
  assert.equal(
    destinationForConfirm(
      "instance",
      "inst-1",
      null,
      "",
      true,
      OtherResourceType.Mod
    ),
    null
  );
  assert.equal(
    destinationForConfirm("custom", "", null, "", true, OtherResourceType.Mod),
    null
  );
});
