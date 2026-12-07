const SUPPORTED_SITES = [
  { name: "CNC1", hosts: ["cnc1.ru", "www.cnc1.ru"] },
  {
    name: "Станкоинструментальный",
    hosts: ["xn--80akihldccewegghem.xn--p1ai"],
  },
  { name: "Technowood", hosts: ["technowood.ru"] },
];

export const SUPPORTED_SITE_MATCHES = SUPPORTED_SITES.flatMap(({ hosts }) =>
  hosts.map((host) => `https://${host}/*`),
);

export function getSupportedSiteName(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:") return null;
    return SUPPORTED_SITES.find(({ hosts }) => hosts.includes(hostname))?.name ?? null;
  } catch {
    return null;
  }
}
