import { browser } from "wxt/browser";

export const SOURCE_ORIGIN = "https://cnc1.ru";
export const TARGET_ORIGIN = "https://xn--80akihldccewegghem.xn--p1ai";
export const SECTION_EDITOR_PATH = "/bitrix/admin/iblock_section_edit.php";
export const SOURCE_REQUEST = "section-copy-read-source";
export const SOURCE_CATALOG_IBLOCK_ID = "536";

export const SEO_TITLE_FIELD = "IPROPERTY_TEMPLATES[SECTION_PAGE_TITLE]";

export function getSourceUrl(value: string, kind: "page" | "image"): URL | null {
  try {
    const url = new URL(value);
    if (url.origin !== SOURCE_ORIGIN && url.origin !== "https://www.cnc1.ru") return null;
    if (url.username || url.password) return null;
    if (kind === "page" && !/^\/catalog\/[^/]/.test(url.pathname)) return null;
    if (kind === "image" && !url.pathname.startsWith("/upload/")) return null;

    const path = kind === "page" ? `${url.pathname.replace(/\/+$/, "")}/` : url.pathname;
    return new URL(`${SOURCE_ORIGIN}${path}`);
  } catch {
    return null;
  }
}

export type SourceColumn = { title: string; code: string; propertyName: string };
export type SourceEditorData = {
  description: string;
  picture: string;
  cover: string;
  columns: SourceColumn[];
  details: SourceColumn[];
  seoTitle: string;
};
export type SourceEditorRequest = { kind: "editor"; iblockId: string; sectionId: string; code?: string };
export type SourceRequest =
  | SourceEditorRequest
  | { kind: "page" | "image" | "parent"; url: string }
  | { kind: "find" | "sitemap"; code: string }
  | { kind: "search"; query: string };
export type SourceResponse =
  | { html: string }
  | { base64: string; mime: string }
  | { editor: SourceEditorData }
  | { sourceUrl: string | null; ambiguous: boolean }
  | { error: string };

export function handleSourceRequest(message: unknown, senderUrl?: string): Promise<SourceResponse> | undefined {
  if (typeof message !== "object" || message === null || !("type" in message) || message.type !== SOURCE_REQUEST) {
    return;
  }

  const sender = senderUrl ? new URL(senderUrl) : null;
  if (sender?.origin !== TARGET_ORIGIN || sender.pathname !== SECTION_EDITOR_PATH) return;
  if (!("kind" in message)) return;
  if (message.kind === "find" || message.kind === "sitemap") {
    if (!("code" in message) || typeof message.code !== "string" || !message.code.trim()) return;
    const code = message.code.trim();
    return message.kind === "find" ? findSourceTab(code) : findInCatalogSitemap(code);
  }
  if (message.kind === "search") {
    if (!("query" in message) || typeof message.query !== "string" || !message.query.trim()) return;
    const url = new URL("/catalog/", SOURCE_ORIGIN);
    url.searchParams.set("q", message.query.trim().slice(0, 100));
    return readSource(url, "page");
  }
  if (message.kind === "editor") {
    if (!("sectionId" in message) || typeof message.sectionId !== "string" || !/^[1-9]\d*$/.test(message.sectionId)) return;
    if (!("iblockId" in message) || typeof message.iblockId !== "string" || !/^[1-9]\d*$/.test(message.iblockId)) return;
    const code = "code" in message && typeof message.code === "string" ? message.code : undefined;
    return readEditor(message.iblockId, message.sectionId, code);
  }
  if (message.kind !== "page" && message.kind !== "image" && message.kind !== "parent") return;
  if (!("url" in message) || typeof message.url !== "string") return;
  const kind = message.kind === "image" ? "image" : "page";
  const url = getSourceUrl(message.url, kind);
  if (!url) return Promise.resolve({ error: "Нужна ссылка на раздел или файл CNC1." });
  return readSource(message.kind === "parent" ? new URL("../", url) : url, kind);
}

export function getSourcePageForCode(path: string | null | undefined, code: string): URL | null {
  if (!path || !code) return null;
  try {
    const url = new URL(path, SOURCE_ORIGIN);
    if (url.username || url.password) return null;
    if (![SOURCE_ORIGIN, "https://www.cnc1.ru", TARGET_ORIGIN].includes(url.origin)) return null;
    const slug = url.pathname.split("/").filter(Boolean).at(-1);
    return slug && decodeURIComponent(slug) === code
      ? getSourceUrl(`${SOURCE_ORIGIN}${url.pathname}`, "page")
      : null;
  } catch {
    return null;
  }
}

async function findSourceTab(code: string): Promise<SourceResponse> {
  const origins = [SOURCE_ORIGIN, "https://www.cnc1.ru"];
  const tabs = await browser.tabs.query({
    url: [
      ...origins.flatMap((origin) => [`${origin}/catalog/*`, `${origin}${SECTION_EDITOR_PATH}*`]),
      `${TARGET_ORIGIN}/catalog/*`,
    ],
  });
  const pages = new Set(tabs.flatMap(({ url }) => {
    const page = url ? getSourceUrl(url, "page") : null;
    const matching = getSourcePageForCode(page?.pathname, code);
    return matching ? [matching.href] : [];
  }));
  if (pages.size > 0) return sourceMatch(pages);

  const editors = await Promise.all(tabs.map(async ({ id, url }) => {
    const editor = url ? getSourceEditorRequest(url) : null;
    if (id === undefined || !editor) return null;
    try {
      const [{ result }] = await browser.scripting.executeScript({
        target: { tabId: id },
        args: [editor.iblockId, editor.sectionId],
        func: (iblockId, sectionId) => {
          const current = new URL(location.href);
          if ((current.origin !== "https://cnc1.ru" && current.origin !== "https://www.cnc1.ru") ||
            current.pathname !== "/bitrix/admin/iblock_section_edit.php" || current.searchParams.get("ID") !== sectionId ||
            current.searchParams.get("IBLOCK_ID") !== iblockId) return;
          return document.getElementById(`form_section_${iblockId}_form`)
            ?.querySelector<HTMLInputElement>('input[name="CODE"]')?.value.trim();
        },
      });
      return result === code ? getEditorUrl(editor.iblockId, editor.sectionId).href : null;
    } catch {
      return null;
    }
  }));
  const matches = new Set(editors.filter((url): url is string => url !== null));
  if (matches.size > 0) return sourceMatch(matches);

  const targetPages = new Set(tabs.flatMap(({ url }) => {
    if (!url?.startsWith(`${TARGET_ORIGIN}/catalog/`)) return [];
    const matching = getSourcePageForCode(url, code);
    return matching ? [matching.href] : [];
  }));
  return sourceMatch(targetPages);
}

function sourceMatch(urls: Set<string>) {
  return { sourceUrl: urls.size === 1 ? urls.values().next().value ?? null : null, ambiguous: urls.size > 1 };
}

async function findInCatalogSitemap(code: string): Promise<SourceResponse> {
  const signal = AbortSignal.timeout(15000);
  const readXml = async (url: string) => {
    const response = await fetch(url, { credentials: "omit", redirect: "error", signal });
    if (!response.ok || !/^(?:text|application)\/xml\b/i.test(response.headers.get("content-type") ?? "")) {
      throw new Error("CNC1 не вернул карту каталога.");
    }
    return response.text();
  };
  const locations = (xml: string) => xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g);

  try {
    const index = await readXml(`${SOURCE_ORIGIN}/sitemap.xml`);
    const prefix = `${SOURCE_ORIGIN}/sitemap_iblock_${SOURCE_CATALOG_IBLOCK_ID}`;
    const parts = new Set(Array.from(locations(index), ([, location]) => location).filter((location) =>
      location.startsWith(prefix) && /^(?:\.part\d+)?\.xml$/.test(location.slice(prefix.length)),
    ));
    const encoded = encodeURIComponent(code);
    const matches = new Set<string>();
    await Promise.all(Array.from(parts, async (part) => {
      const xml = await readXml(part);
      for (const [, location] of locations(xml)) {
        if (!location.startsWith(`${SOURCE_ORIGIN}/catalog/`) || (!location.includes(code) && !location.includes(encoded))) continue;
        const page = getSourcePageForCode(location, code);
        if (page) matches.add(page.href);
      }
    }));
    return sourceMatch(matches);
  } catch {
    return { error: "Не удалось прочитать карту каталога CNC1." };
  }
}

export function getSourceEditorRequest(value: string): SourceEditorRequest | null {
  try {
    const url = new URL(value);
    if (url.origin !== SOURCE_ORIGIN && url.origin !== "https://www.cnc1.ru") return null;
    if (url.username || url.password || url.pathname !== SECTION_EDITOR_PATH) return null;
    const iblockId = url.searchParams.get("IBLOCK_ID");
    const sectionId = url.searchParams.get("ID");
    if (!iblockId || !sectionId || !/^[1-9]\d*$/.test(iblockId) || !/^[1-9]\d*$/.test(sectionId)) return null;
    return { kind: "editor", iblockId, sectionId };
  } catch {
    return null;
  }
}

function getEditorUrl(iblockId: string, sectionId: string): URL {
  const url = new URL(SECTION_EDITOR_PATH, SOURCE_ORIGIN);
  url.search = new URLSearchParams({ IBLOCK_ID: iblockId, type: "aspro_max_catalog", lang: "ru", ID: sectionId }).toString();
  return url;
}

async function readEditor(iblockId: string, sectionId: string, code?: string): Promise<SourceResponse> {
  const url = getEditorUrl(iblockId, sectionId);
  let tabId: number | undefined;
  try {
    const tab = await browser.tabs.create({ url: url.href, active: false });
    tabId = tab.id;
    if (tabId === undefined) throw new Error();
    await waitForEditor(tabId);
    const [{ result }] = await browser.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [{ iblockId, sectionId, code: code ?? "", seoField: SEO_TITLE_FIELD }],
      func: ({ iblockId, sectionId, code, seoField }): SourceEditorData | null => {
        const url = new URL(location.href);
        if (url.origin !== "https://cnc1.ru" || url.pathname !== "/bitrix/admin/iblock_section_edit.php" ||
          url.searchParams.get("ID") !== sectionId || url.searchParams.get("IBLOCK_ID") !== iblockId) return null;
        const form = document.getElementById(`form_section_${iblockId}_form`);
        if (!form) return null;
        if (code && form.querySelector<HTMLInputElement>('input[name="CODE"]')?.value !== code) return null;
        const description = form.querySelector<HTMLTextAreaElement>('textarea[name="UF_SECTION_DESCR"]')?.value.trim() ?? "";
        const picture = form.querySelector('input[type="file"][name="UF_CHERTEZH"]')?.closest("tr")
          ?.querySelector<HTMLAnchorElement>('a[href^="/upload/"]')?.href ?? "";
        const coverInput = form.querySelector('#bx_file_picture_block .adm-fileinput-item-saved input[name="PICTURE"][id$="Value"]');
        const coverId = coverInput?.id.slice(0, -"Value".length) ?? "";
        const fileInput = (window as Window & { BX?: { UI?: { FileInput?: {
          getInstance(id: string): { values?: Record<string, { real_url?: string }> } | undefined;
        } } } }).BX?.UI?.FileInput;
        const cover = fileInput?.getInstance("bx_file_picture")?.values?.[coverId]?.real_url ?? "";
        const readProperties = (prefix: string) => Array.from(form.querySelectorAll<HTMLSelectElement>(
          `select[name^="${prefix}["][name$="[VALUE]"]`,
        ))
          .filter((select) => select.value && select.value !== "-")
          .map((select) => {
            const name = form.querySelector<HTMLInputElement>(`input[name="${select.name.replace(/\[VALUE\]$/, "[NAME]")}"]`);
            const sort = form.querySelector<HTMLInputElement>(`input[name="${select.name.replace(/\[VALUE\]$/, "[SORT]")}"]`);
            const propertyName = select.selectedOptions[0]?.textContent?.trim().replace(/\s*\([^()]+\)$/, "") || select.value;
            const title = name?.value.trim() || propertyName;
            return { code: select.value, title, propertyName, sort: Number(sort?.value) || 0 };
          })
          .sort((a, b) => a.sort - b.sort)
          .map(({ code, title, propertyName }) => ({ code, title, propertyName }));
        const customSeoTitle = form.querySelector<HTMLInputElement>(`input[type="checkbox"][name="${seoField}[INHERITED]"]`);
        const seoTitle = form.querySelector<HTMLTextAreaElement>(`textarea[name="${seoField}[TEMPLATE]"]`)?.value ?? "";
        return {
          description,
          picture,
          cover,
          columns: readProperties("UF_PROPS_PRODUCT_T"),
          details: readProperties("UF_PROPS_PRODUCT_DETAIL_T"),
          seoTitle: customSeoTitle?.checked && seoTitle.trim() ? seoTitle : "",
        };
      },
    });
    if (result) return { editor: result };
  } catch (error) {
    console.debug("[SectionCopy] Не удалось прочитать форму CNC1:", error);
  } finally {
    if (tabId !== undefined) await browser.tabs.remove(tabId).catch(() => undefined);
  }
  return { error: "Форма CNC1 недоступна. Проверьте вход в админку CNC1." };
}

function waitForEditor(tabId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const hasLoaded = (tab: { status?: string; url?: string; pendingUrl?: string }) =>
      tab.status === "complete" && !tab.pendingUrl && tab.url?.startsWith(`${SOURCE_ORIGIN}/`);
    const finish = (error?: Error) => {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(onUpdated);
      if (error) reject(error);
      else resolve();
    };
    const onUpdated = (id: number, _change: unknown, tab: { status?: string; url?: string; pendingUrl?: string }) => {
      if (id === tabId && hasLoaded(tab)) finish();
    };
    const timer = setTimeout(() => finish(new Error("CNC1 не загрузился.")), 15000);
    browser.tabs.onUpdated.addListener(onUpdated);
    void browser.tabs.get(tabId).then((tab) => {
      if (hasLoaded(tab)) finish();
    }, () => finish(new Error("Вкладка CNC1 недоступна.")));
  });
}

async function readSource(url: URL, kind: "page" | "image"): Promise<SourceResponse> {
  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return { error: `CNC1 вернул HTTP ${response.status}.` };

    const mime = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (kind === "page") {
      if (mime !== "text/html") return { error: "CNC1 не вернул страницу каталога." };
      return { html: await response.text() };
    }

    if (!/^image\/(jpeg|png|gif|webp|avif|bmp)$/.test(mime)) {
      return { error: "CNC1 не вернул поддерживаемый файл изображения." };
    }
    const limit = 8 * 1024 * 1024;
    if (Number(response.headers.get("content-length")) > limit) return { error: "Изображение больше 8 МБ." };
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > limit) return { error: "Изображение больше 8 МБ." };
    const chunks: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += 16384) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
    }
    return { base64: btoa(chunks.join("")), mime };
  } catch {
    return { error: "Не удалось загрузить данные с CNC1. Проверьте ссылку и повторите попытку." };
  }
}
