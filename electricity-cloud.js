"use strict";
(() => {
  const config = window.ELECTRICITY_FIREBASE;
  const legacy = "mc_electricity_history";
  const publicKey = legacy + ":public:v1";
  const remoteKey = publicKey + ":remote";
  const publicPath = "electricityPublic/records";
  let authSDK, dbSDK, auth, db, account = null, connected = false, loaded = false;
  let remote = null, status = "", admin = false, working = false, importing = false, oldPrivate = [];
  let authGeneration = 0;
  const tr = (en, es) => document.getElementById("languageSelect")?.value === "es" ? es : en;
  const refresh = () => window.electricityHistory?.refresh();
  const tell = (en, es) => { status = tr(en, es); refresh(); };
  const read = (key) => {
    try { const rows = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(rows) ? rows.filter(Boolean) : []; }
    catch { return []; }
  };
  const save = (key, rows) => localStorage.setItem(key, JSON.stringify(rows));
  const uid = () => account?.uid || "";
  const pendingKey = (id = uid()) => legacy + ":public:pending:" + (id || "guest");
  const pending = (id = uid()) => read(pendingKey(id));
  const migratedKey = (id = uid()) => legacy + ":public:imported:" + (id || "guest");
  const same = (a,b) => String(a) === String(b);
  const allowedId = id => typeof id === "string" && /^[a-zA-Z0-9_%~-]{1,500}$/.test(id);
  const recordFields = new Set(["id","ownerUid","clientName","unitNumber","checkIn","checkOut","prevReading","currReading",
    "rateColones","exchangeRate","vatRate","consumption","subtotalColones","vatAmount","totalColones","totalUSD","date","updatedAt",
    "preparedName","preparedTitle","status","paidAt","paymentMethod","workflow","kind","month","closedAt"]);
  const clean = value => JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(value).filter(([key])=>recordFields.has(key)))));
  function apply(rows, action) {
    if (action.kind === "delete") return rows.filter(r => !same(r.id, action.id));
    if (action.kind === "upsert") return [action.record, ...rows.filter(r => !same(r.id, action.record.id))];
    return rows;
  }
  function syncView() {
    const rows = remote === null ? read(remoteKey) : remote;
    if (remote !== null) save(remoteKey, remote);
    const list = [...pending("guest"), ...(uid() ? pending() : [])].reduce(apply, rows);
    save(publicKey, list.sort((a,b) => String(b.date || b.closedAt || "").localeCompare(String(a.date || a.closedAt || ""))));
    refresh();
  }
  function withOwner(record) {
    return {...record, id: String(record.id), ownerUid: record.ownerUid || uid()};
  }
  function canEdit(record) {
    return !!record && (admin || (uid() && record.ownerUid === uid()) ||
      (!record.ownerUid && pending("guest").some(a => a.kind === "upsert" && same(a.record.id, record.id))));
  }
  function addAction(action, id = uid()) {
    save(pendingKey(id), [...pending(id), {...action, job: crypto.randomUUID?.() || String(Date.now()) + Math.random()}]);
  }
  function claimGuest() {
    const actions = pending("guest");
    if (!uid() || !actions.length) return;
    // Store the new queue first; leave the guest queue intact if saving fails.
    const claimed = actions.map(a => a.kind === "upsert" ? {...a, record:withOwner(a.record)} : a);
    const jobs = new Set(pending().map(a => a.job));
    save(pendingKey(), [...pending(), ...claimed.filter(a => !jobs.has(a.job))]);
    localStorage.removeItem(pendingKey("guest"));
  }
  async function drain() {
    if (working || importing || !connected || !loaded || !uid() || !db) return;
    working = true;
    const actor = uid(), key = pendingKey(actor);
    try {
      while (actor === uid() && connected && pending(actor).length) {
        const action = pending(actor)[0];
        const id = String(action.record?.id ?? action.id);
        if (!allowedId(id)) throw new Error("Invalid invoice identifier");
        const ref = dbSDK.ref(db, publicPath + "/" + id);
        if (action.kind === "upsert") {
          const record = clean(action.record);
          await dbSDK.set(ref, record);
        } else if (action.kind === "delete") {
          await dbSDK.remove(ref);
        }
        // Remove only the confirmed action, retaining later local changes.
        save(key, pending(actor).filter(a => a.job !== action.job));
        if (actor === uid()) {
          syncView();
        }
      }
      if (actor === uid() && !pending(actor).length)
        tell("Public history · saved in Firebase", "Historial público · guardado en Firebase");
    } catch (e) {
      if (actor === uid()) tell("Could not sync; changes remain on this device: " + e.message,
        "No se pudo sincronizar; los cambios siguen en este dispositivo: " + e.message);
    } finally {
      working = false;
      if (actor !== uid()) drain();
      refresh();
    }
  }
  function eligibleOld() {
    if (!uid()) return [];
    const oldImported = localStorage.getItem(legacy + ":imported:" + uid());
    const oldGuest = read(legacy);
    const candidates = [...(oldImported === JSON.stringify(oldGuest) ? [] : oldGuest), ...oldPrivate];
    const byId = new Map();
    for (const record of candidates) {
      if (record && record.id != null && record.kind !== "month-close") byId.set(String(record.id), record);
    }
    const imported = new Set(read(migratedKey()).map(String));
    return [...byId.values()].filter(r => !imported.has(String(r.id)));
  }
  const keyPart = id => encodeURIComponent(String(id)).replace(/[^a-zA-Z0-9_%~-]/g, c => "%" + c.charCodeAt(0).toString(16));
  function matches(a,b) {
    return a && b && ["clientName","unitNumber","checkIn","checkOut","date","totalUSD"].every(k => same(a[k],b[k]));
  }
  async function importRecord(record, actor) {
    const original = String(record.id);
    const base = "import_" + keyPart(original);
    const ids = [base, base + "_" + keyPart(actor)];
    for (const id of ids) {
      if (!allowedId(id)) throw new Error("Invalid old invoice identifier");
      const ref = dbSDK.ref(db, publicPath + "/" + id);
      const entry = clean({...record, id, ownerUid:actor});
      const before = (await dbSDK.get(ref)).val();
      if (matches(before, entry)) return;
      if (before !== null) continue;
      try {
        const result = await dbSDK.runTransaction(ref, existing => existing === null ? entry : undefined, {applyLocally:false});
        if (result.committed || matches(result.snapshot.val(), entry)) return;
      } catch (e) {
        // Another import may have created this ID between the read and the transaction.
        const after = (await dbSDK.get(ref)).val();
        if (matches(after, entry)) return;
        if (!after) throw e;
      }
      // A different old invoice with the same ID must not be overwritten.
    }
    throw new Error("An old invoice has a conflicting identifier");
  }
  async function readPrivate(actor, generation) {
    oldPrivate = [];
    if (!actor || account?.isAnonymous) { refresh(); return; }
    const scoped = read(legacy + ":user:" + actor);
    try {
      const snap = await dbSDK.get(dbSDK.ref(db, "electricity/" + actor));
      const data = snap.val();
      let rows = data && Array.isArray(data.records) ? data.records : scoped;
      // Keep pending private edits/deletions within that private history, never the public history.
      for (const action of read(legacy + ":pending:" + actor)) {
        rows = action.kind === "clear" ? [] : apply(rows, action);
      }
      if (generation === authGeneration) { oldPrivate = rows; refresh(); }
    } catch {
      if (generation === authGeneration) { oldPrivate = scoped; refresh(); }
    }
  }
  const cloud = window.electricCloud = {
    get storageKey() { return publicKey; },
    get uid() { return uid() || null; },
    get anonymous() { return !!account?.isAnonymous; },
    get admin() { return admin; },
    get connected() { return connected && loaded; },
    get localPending() { return pending("guest").length > 0 || (!!uid() && pending().length > 0); },
    get status() { return status; },
    canEdit, withOwner,
    async signIn() {
      if (!auth || !authSDK) { tell("Online sign-in unavailable.", "No se puede ingresar en línea."); return; }
      if (uid() && pending().length) {
        tell("Sync pending changes before switching accounts.", "Sincronizá los cambios pendientes antes de cambiar de cuenta.");
        return;
      }
      try { await authSDK.signInWithPopup(auth, new authSDK.GoogleAuthProvider()); }
      catch (e) { tell("Sign-in was not completed: " + e.message, "No se completó el ingreso: " + e.message); }
    },
    async signOut() {
      if (!auth || cloud.localPending) {
        tell("Sync pending changes before signing out.", "Sincronizá los cambios pendientes antes de salir."); return;
      }
      await authSDK.signOut(auth);
    },
    change(action) {
      if (action.kind === "clear") return;
      if (action.kind === "upsert") action = {...action, record:withOwner(action.record)};
      addAction(action);
      syncView();
      if (cloud.connected && uid()) { tell("Saving to Firebase…", "Guardando en Firebase…"); drain(); }
      else tell("Saved on this device · will sync when connected.", "Guardado en este dispositivo · se sincronizará al conectar.");
    },
    importable() { return eligibleOld(); },
    async importLocal() {
      if (working || importing || !cloud.connected || !uid()) return;
      const actor = uid(), records = eligibleOld();
      importing = true;
      try {
        for (const record of records) {
          if (actor !== uid()) throw new Error("Account changed");
          await importRecord(record, actor);
          const key = migratedKey(actor);
          save(key, [...new Set([...read(key), String(record.id)])]);
        }
        tell("Previous invoices published. Private originals were not changed.",
          "Facturas anteriores publicadas. Los originales privados no se modificaron.");
      } catch(e) {
        tell("Import paused: " + e.message, "Importación pausada: " + e.message);
      } finally { importing = false; refresh(); drain(); }
    },
    retry() { if (uid()) { claimGuest(); drain(); } },
  };
  if (!config?.apiKey || !config?.databaseURL) {
    tell("Online storage is not configured.", "El guardado en línea no está configurado."); return;
  }
  (async () => {
    try {
      const version="12.19.0";
      const [app,a,d] = await Promise.all([
        import(`https://www.gstatic.com/firebasejs/${version}/firebase-app.js`),
        import(`https://www.gstatic.com/firebasejs/${version}/firebase-auth.js`),
        import(`https://www.gstatic.com/firebasejs/${version}/firebase-database.js`),
      ]);
      authSDK=a; dbSDK=d;
      const client=app.initializeApp(config);
      auth=a.getAuth(client); db=d.getDatabase(client);
      d.onValue(d.ref(db, ".info/connected"), snap => {
        connected = snap.val() === true;
        if (connected && loaded) drain();
        refresh();
      });
      d.onValue(d.ref(db, publicPath), snap => {
        loaded=true;
        remote=Object.values(snap.val() || {}).filter(r => r && r.id !== undefined);
        syncView();
        if (!cloud.localPending) tell("Public history · viewable by anyone", "Historial público · visible para cualquier persona");
        drain();
      }, error => {
        loaded=false;
        tell("Public history unavailable. Firebase rules must be configured.",
          "Historial público no disponible. Hay que configurar los permisos de Firebase.");
      });
      a.onAuthStateChanged(auth, async user => {
        const generation=++authGeneration;
        account=user; admin=false; oldPrivate=[];
        syncView();
        if (!user) {
          try { await a.signInAnonymously(auth); }
          catch(e) { tell("Guest access is not enabled; sign in with Google or wait for Firebase setup.",
            "El acceso sin cuenta no está habilitado; ingresá con Google o esperá la configuración de Firebase."); }
          return;
        }
        claimGuest(); syncView();
        try {
          const snap=await d.get(d.ref(db, "electricityPublicAdmins/" + user.uid));
          if (generation === authGeneration) { admin=snap.val() === true; refresh(); }
        } catch {}
        if (generation === authGeneration) { readPrivate(user.uid, generation); drain(); }
      });
    } catch(e) {
      tell("Online storage could not load. Changes stay on this device.",
        "No se pudo cargar el historial en línea. Los cambios quedan en este dispositivo.");
    }
  })();
})();
