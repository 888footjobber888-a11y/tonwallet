const $ = (s) => document.querySelector(s);
const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

/* ---------- темы ---------- */
const PRESETS = {
  night:  { bg: "#0f1420", card: "#1a2233", text: "#eef2ff", accent: "#3b82f6", onaccent: "#ffffff" },
  light:  { bg: "#f2f4f8", card: "#ffffff", text: "#111827", accent: "#2563eb", onaccent: "#ffffff" },
  neon:   { bg: "#09090b", card: "#18181b", text: "#f4f4f5", accent: "#a3e635", onaccent: "#111111" },
  sakura: { bg: "#fff1f5", card: "#ffffff", text: "#4a1d2f", accent: "#db2777", onaccent: "#ffffff" },
};
let theme = { ...PRESETS.night };
try { Object.assign(theme, JSON.parse(localStorage.getItem("theme"))); } catch {}

function applyTheme() {
  for (const [key, value] of Object.entries(theme)) {
    document.documentElement.style.setProperty(`--${key}`, value);
    const input = $(`[data-var="${key}"]`);
    if (input) input.value = value;
  }
  try { localStorage.setItem("theme", JSON.stringify(theme)); } catch {}
}
document.querySelectorAll("[data-var]").forEach((i) =>
  i.addEventListener("input", () => { theme[i.dataset.var] = i.value; applyTheme(); }));
document.querySelectorAll("[data-preset]").forEach((b) =>
  b.addEventListener("click", () => { theme = { ...PRESETS[b.dataset.preset] }; applyTheme(); }));
applyTheme();

/* ---------- помощники ---------- */
let toastTimer;
function toast(text) {
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 4000);
}
async function api(path, params) {
  const r = await fetch(`${path}?${new URLSearchParams(params)}`);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Ошибка сервера");
  return data;
}
// всё из блокчейна вставляем только как текст: в названиях NFT бывает что угодно
function el(tag, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  return node;
}
function formatTon(nano) {
  const n = BigInt(nano);
  const frac = (n % 1000000000n).toString().padStart(9, "0").replace(/0+$/, "");
  return `${n / 1000000000n}${frac ? "." + frac : ""}`;
}
function toNano(text) {
  const m = text.trim().replace(",", ".").match(/^(\d+)(?:\.(\d{1,9}))?$/);
  if (!m) throw new Error("Неверная сумма");
  const nano = BigInt(m[1]) * 1000000000n + BigInt((m[2] || "").padEnd(9, "0"));
  if (nano <= 0n) throw new Error("Сумма должна быть больше нуля");
  return nano.toString();
}

/* ---------- кошелёк ---------- */
const tonConnect = new TON_CONNECT_UI.TonConnectUI({
  manifestUrl: `${location.origin}/tonconnect-manifest.json`,
  buttonRootId: "connect",
});
let account = null;
let loadId = 0;
const isTestnet = () => account.chain === "-3";

async function load() {
  const id = ++loadId; // чтобы ответы от прошлого кошелька не перетёрли новые
  const params = { address: account.address, testnet: isTestnet() };
  $("#net").textContent = isTestnet() ? "ТЕСТОВАЯ СЕТЬ" : "Баланс";
  $("#balance").textContent = "…";
  for (const s of ["#nfts", "#domains", "#history"]) $(s).replaceChildren(el("p", "Загрузка…"));

  const part = async (path, render, target) => {
    try {
      const data = await api(path, params);
      if (id === loadId) render(data);
    } catch (e) {
      if (id !== loadId) return;
      if (target) $(target).replaceChildren(el("p", e.message));
      toast(e.message);
    }
  };

  await part("/api/wallet", (w) => {
    $("#balance").textContent = `${formatTon(w.balance)} TON`;
    $("#address").textContent = w.address;
    $("#qr").src = `/api/qr?text=${encodeURIComponent("ton://transfer/" + w.address)}`;
  });

  await part("/api/nfts", ({ nfts, domains }) => {
    $("#nfts").replaceChildren(...(nfts.length ? nfts.map((n) => {
      const card = el("div", "", "card");
      if (n.image.startsWith("https://")) {
        const img = el("img");
        img.src = n.image;
        img.alt = n.name;
        img.loading = "lazy";
        card.append(img);
      }
      card.append(el("b", n.name), el("small", n.collection));
      return card;
    }) : [el("p", "NFT пока нет")]));
    $("#domains").replaceChildren(...(domains.length
      ? domains.map((d) => el("div", d, "row"))
      : [el("p", "Доменов пока нет")]));
  }, "#nfts");

  await part("/api/history", (events) => {
    $("#history").replaceChildren(...(events.length ? events.map((e) => {
      const row = el("div", "", "row");
      const date = new Date(e.time * 1000).toLocaleString("ru-RU");
      row.append(el("b", e.title + (e.ok ? "" : " (не прошло)")), el("div", e.text), el("small", date));
      return row;
    }) : [el("p", "Операций пока нет")]));
  }, "#history");
}

tonConnect.onStatusChange((wallet) => {
  account = wallet?.account ?? null;
  loadId++;
  $("#app").hidden = !account;
  $("#hello").hidden = !!account;
  // убираем данные прошлого кошелька
  $("#address").textContent = "";
  $("#qr").removeAttribute("src");
  if (account) load();
});

$("#refresh").onclick = () => load();
$("#copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("#address").textContent);
    toast("Скопировано");
  } catch { toast("Не вышло, выдели адрес вручную"); }
};
document.querySelectorAll("[data-tab]").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== b.dataset.tab));
  }));

$("#sendForm").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const sender = account;
    const amount = toNano(form.amount.value);
    const prepared = await api("/api/prepare", {
      to: form.to.value, comment: form.comment.value, testnet: isTestnet(),
    });
    // для домена показываем, в какой адрес он превратился
    if (!confirm(`Отправить ${formatTon(amount)} TON на\n${prepared.address}?`)) return;
    const message = { address: prepared.address, amount };
    if (prepared.payload) message.payload = prepared.payload;
    await tonConnect.sendTransaction({
      validUntil: Math.floor(Date.now() / 1000) + 300,
      network: sender.chain,
      from: sender.address,
      messages: [message],
    });
    toast("Отправлено в сеть. Обнови баланс через несколько секунд.");
    form.reset();
  } catch (e) {
    toast(/reject/i.test(e.message) ? "Отменено в кошельке" : e.message);
  } finally {
    button.disabled = false;
  }
};
