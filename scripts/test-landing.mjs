// Test strony powitalnej: npm run test:landing (bez przeglądarki, bez modelu i bez bazy).
// 1. Ton z PRODUKT.md: bez wykrzykników, żargonu i obietnic bez pokrycia; bez wymyślonych cen, opinii i liczb użytkowników.
// 2. Prawdziwość: każde zdanie o możliwościach agenta ma pokrycie w kodzie aplikacji (przykład, plan, profil, maile, briefing, limity).
// 3. Bezpieczeństwo: strona nie wywołuje modelu ani bazy; pozostałe strony i endpointy nadal wymagają logowania.
// 4. Ruch: animowane są tylko przesunięcie i przezroczystość, a przy ograniczonych animacjach ruchu nie ma.
import { readFileSync } from "node:fs";
import { register } from "node:module";

process.emitWarning = () => {};
register("./test-loader.mjs", import.meta.url);

let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "OK    " : "BŁĄD "} ${name}${detail ? `  |  ${detail}` : ""}`);
};
const section = (title) => console.log(`\n=== ${title} ===`);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (path) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const content = await import(new URL("../app/_welcome/content.ts", import.meta.url));
const shared = await import(new URL("../lib/landing-content.ts", import.meta.url));
const texts = content.allTexts();
const all = texts.join("\n");

// ------------------------------------------------------------------
section("1. Ton: spokojnie, rzeczowo, bez żargonu i obietnic bez pokrycia (PRODUKT.md)");
check("na stronie jest co najmniej 40 tekstów do sprawdzenia", texts.length >= 40, `tekstów: ${texts.length}`);
check("żadnego wykrzyknika", !all.includes("!"));
const jargon = all.match(/\b(token\w*|prompt\w*|api|llm|rls|webhook\w*|cron\w*|endpoint\w*|backend|frontend|saas|workflow|onboarding|dashboard|machine learning)\b/gi);
check("bez żargonu technicznego (token, prompt, API, webhook, cron…)", !jargon, jargon ? jargon.join(", ") : "");
const promises = all.match(/(gwarantuj\w*|na pewno|zawsze|nigdy|bez wysiłku|natychmiast|w kilka (sekund|minut)|100\s?%|bezbłędn\w*|najlepsz\w*|najlepiej|rewolucj\w*|cudown\w*|idealn\w*)/gi);
check("bez obietnic bez pokrycia (gwarancje, „zawsze”, „najlepiej”, „w kilka minut”)", !promises, promises ? promises.join(", ") : "");
const invented = all.match(/(\d+\s?(zł|PLN|€|euro)|\$|cennik|cena\b|ceny\b|zaufali|zaufało|klienci mówią|opinie klientów|tysiące użytkowników|\d+\s?(tys\.|tysięcy) (osób|użytkowników|firm))/gi);
check("bez wymyślonych cen, opinii klientów i liczb użytkowników", !invented, invented ? invented.join(", ") : "");
check("nazwa agenta z PRODUKT.md w nagłówku strony i w stopce", read("PRODUKT.md").startsWith(`Nazwa agenta: ${shared.PRODUCT_NAME}`) && content.META.title.includes(shared.PRODUCT_NAME) && all.includes(shared.PRODUCT_NAME));
check("przycisk główny ma tekst „Zacznij za darmo” (górna część i dół strony)", content.HERO.cta === "Zacznij za darmo" && content.FINAL.cta === "Zacznij za darmo");
check("tytuł i opis strony są ustawione (opis 60–200 znaków)", content.META.title.length > 10 && content.META.description.length >= 60 && content.META.description.length <= 200, `opis: ${content.META.description.length} znaków`);
const sentences = texts.flatMap((t) => t.split(/(?<=[.?])\s+/)).filter((s) => s.trim().length > 0);
const longest = sentences.reduce((a, b) => (b.length > a.length ? b : a), "");
check("zdania są krótkie (najdłuższe do 210 znaków)", longest.length <= 210, `najdłuższe: ${longest.length} znaków`);
const landing = read("app/_welcome/landing.tsx");
check("jeden nagłówek główny (h1)", (landing.match(/<h1\b/g) ?? []).length === 1);

// ------------------------------------------------------------------
section("2. Prawdziwość: zdania o możliwościach mają pokrycie w kodzie");
const produkt = read("PRODUKT.md");
const exampleLine = produkt.split("\n").find((l) => l.startsWith("Przykładowe pytanie do agenta:"))?.replace("Przykładowe pytanie do agenta:", "").trim();
check("przykładowe pytanie na stronie i w czacie jest dokładnie tym z PRODUKT.md", exampleLine === shared.EXAMPLE_QUESTION && content.DEMO.question === shared.EXAMPLE_QUESTION, exampleLine ?? "brak");
check("czat ma gotowy przykład do kliknięcia (to samo pytanie)", /import \{ EXAMPLE_QUESTION \} from "@\/lib\/landing-content"/.test(read("app/chat.tsx")) && /onClick=\{sendExample\}/.test(read("app/chat.tsx")));
const prompt = read("lib/system-prompt.ts");
check("plan dnia: instrukcja czatu każe układać zadania od najważniejszego, z uzasadnieniem miejsca na liście", /Plan dnia i tygodnia/.test(prompt) && /ułóż jedną\s+ponumerowaną listę na dziś: zadania od najważniejszego/.test(prompt) && /dlaczego jest na tym miejscu/.test(prompt));
check("plan dnia: agent prosi o listę zadań jednym ciągiem i o godziny pracy, gdy ich nie ma", /listę zadań wklejoną w jednym\s+ciągu/.test(prompt) && /godziny pracy/.test(prompt));
check("plan dnia: wskazuje, co oddać współpracownikowi", /oddać współpracownikowi/.test(prompt) && /oddać współpracownikowi/.test(content.PROBLEM.withParts.join("")));
check("agent nie obiecuje poczty ani zewnętrznych systemów (instrukcja to mówi, a FAQ tak samo)", /nie masz dostępu do poczty ani do zewnętrznych systemów/.test(prompt) && /Nie ma dostępu do Twojej poczty ani do zewnętrznych systemów/.test(content.FAQ.items.map((i) => i.a).join(" ")));
const pkg = JSON.parse(read("package.json"));
const mailLibs = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((n) => /imap|nodemailer|googleapis|gmail|activenow|smtp|mailgun|sendgrid|resend/i.test(n));
check("w projekcie nie ma bibliotek do poczty ani ActiveNow (strona o nich nie wspomina)", mailLibs.length === 0 && !/ActiveNow|skrzynk\w* pocztow/i.test(all), mailLibs.join(", "));
const chat = read("lib/agent-chat.ts");
check("pamięć: narzędzie zapiszProfil jest w czacie, a profil można poprawić i wyczyścić", /zapiszProfil: createZapiszProfilTool/.test(chat) && /export async function DELETE/.test(read("app/api/profile/route.ts")) && /export async function PATCH/.test(read("app/api/profile/route.ts")));
check("pamięć: opis zapiszProfil dopuszcza fakty o sobie (godziny pracy i stałe terminy)", /godziny pracy/.test(read("lib/profile-content.ts")));
check("pamięć: profil trafia do instrukcji w każdej rozmowie", /formatProfileForInstructions\(await loadProfile/.test(chat));
const triageShared = read("lib/email-triage-shared.ts");
const maxEmails = Number(triageShared.match(/MAX_EMAILS = (\d+)/)?.[1]);
check("maile: limit w kodzie to 10, a strona pisze „do dziesięciu maili”", maxEmails === 10 && /do dziesięciu maili/.test(content.FEATURES.items[2].text), `MAX_EMAILS = ${maxEmails}`);
check("maile: strona „Triage maili” niczego nie wysyła i układa od najwyższego priorytetu", /Niczego nie wysyła/.test(read("app/email-triage/email-triage.tsx")) && /od najwyższego priorytetu/.test(read("lib/email-triage.ts")));
const vercel = JSON.parse(read("vercel.json"));
check("briefing: harmonogram tylko w dni robocze (1-5), a strona pisze „w dni robocze”", /\* \* 1-5$/.test(vercel.crons?.[0]?.schedule ?? "") && /w dni robocze/i.test(content.FEATURES.extra), vercel.crons?.[0]?.schedule);
check("briefing: zakładka „Briefingi” jest w menu czatu", /href="\/briefings"/.test(read("app/workspace.tsx")) && /Briefingi/.test(read("app/workspace.tsx")) && /Briefingi/.test(content.FEATURES.extra));
const rules = read("lib/usage-rules.ts");
check("limity: domyślnie 50 próśb na godzinę (kod) i tyle samo na stronie", /DEFAULT_RATE_LIMIT_PER_HOUR = 50/.test(rules) && /domyślnie 50 na godzinę/.test(content.FAQ.items[1].a));
check("limity: dzienny limit odnawia się o północy czasu polskiego (kod i strona)", /DEFAULT_DAILY_TOKEN_LIMIT/.test(rules) && /warsawDayBounds/.test(read("lib/usage-limit.ts")) && /o północy czasu polskiego/.test(content.FAQ.items[1].a));
check("limity: wiadomość do 4000 znaków (kod i strona)", /MAX_MESSAGE_LENGTH = 4000/.test(read("lib/input-guard.ts")) && /do 4000 znaków/.test(content.FAQ.items[1].a));
check("dane: numery PESEL i kart są odrzucane (kod) i strona o tym mówi", /findSensitiveNumber\(trimmed\)/.test(read("lib/input-guard.ts")) && /PESEL ani kart płatniczych/.test(content.FAQ.items[0].a));
check("dane: rozmowy i profil należą do konta (RLS w kodzie) i strona mówi to samo", /RLS/.test(read("lib/chat-store.ts")) && /RLS/.test(read("lib/profile-store.ts")) && /własne rozmowy i własny profil/.test(content.FAQ.items[0].a));
const login = read("app/login/login-form.tsx");
check("konto: rejestracja e-mailem i hasłem oraz przez Google (kod) i przycisk otwiera „Załóż konto”", /signUp\(/.test(login) && /Zaloguj przez Google/.test(login) && /tryb"\) === "rejestracja"/.test(login) && shared.SIGNUP_HREF === "/login?tryb=rejestracja");
check("niczego nie trzeba instalować: strona działa w przeglądarce (aplikacja Next.js, bez pliku instalatora)", !/electron|capacitor|tauri/i.test(Object.keys(pkg.dependencies).join(" ")));

// ------------------------------------------------------------------
section("3. Bezpieczeństwo: strona powitalna nie wywołuje modelu ani bazy, reszta wymaga logowania");
const welcomeFiles = ["app/_welcome/landing.tsx", "app/_welcome/content.ts", "app/_welcome/reveal-controller.tsx", "lib/landing-content.ts"];
const forbidden = /from "(ai|@ai-sdk\/[^"]+|@openrouter\/[^"]+|@supabase\/[^"]+|@\/lib\/(supabase|usage-limit|auth|agent-[a-z]+|knowledge-[a-z]+|embeddings|security-[a-z]+|briefing[a-z-]*|webhook[a-z-]*|chat-store|profile-store))"/;
check("pliki strony powitalnej nie importują modelu, bazy ani logowania", welcomeFiles.every((f) => !forbidden.test(code(f))), welcomeFiles.filter((f) => forbidden.test(code(f))).join(", "));
check("jedyny kod w przeglądarce to sterownik pojawiania się (reveal-controller), bez zapytań sieciowych", /^"use client"/.test(read("app/_welcome/reveal-controller.tsx")) && !/fetch\(|XMLHttpRequest|sendBeacon/.test(code("app/_welcome/reveal-controller.tsx")) && !/"use client"/.test(landing));
const page = code("app/page.tsx");
check("pod „/” bez logowania jest strona powitalna, z logowaniem czat", /if \(!user\) \{[\s\S]*?return <Landing \/>;[\s\S]*?\}\s*return \(\s*<main[\s\S]*?<Workspace/.test(page));
check("link do rozmowy (/?c=…) bez logowania nadal prowadzi przez logowanie", /isConversationId\(c\)\) redirect\(`\/login\?next=/.test(page));
const proxy = code("lib/supabase/proxy.ts");
check("plik pośredniczący: tylko „/” (bez ?c=) jest wyjęty spod przekierowania na logowanie", /const isHome = path === "\/" && !request\.nextUrl\.searchParams\.has\("c"\)/.test(proxy) && /!user && !isLogin && !isAuthRoute && !isApi && !isHome/.test(proxy));
const protectedPages = ["app/misje/page.tsx", "app/dashboard/page.tsx", "app/history/page.tsx", "app/profile/page.tsx", "app/briefings/page.tsx", "app/email-triage/page.tsx", "app/upload/page.tsx", "app/admin/security/page.tsx"];
check("wszystkie pozostałe strony nadal sprawdzają sesję i przekierowują na /login", protectedPages.every((f) => /redirect\("\/login"\)/.test(read(f))), protectedPages.filter((f) => !/redirect\("\/login"\)/.test(read(f))).join(", "));
check("strony /upload i /admin/security nadal sprawdzają administratora", /isAdmin\(user\)/.test(read("app/upload/page.tsx")) && /isAdmin\(user\)/.test(read("app/admin/security/page.tsx")));
const routes = ["agent", "missions", "email-triage", "image", "knowledge", "dashboard/summary", "profile"].map((r) => `app/api/${r}/route.ts`);
check("endpointy nadal sprawdzają sesję (getAuthContext albo getAuthUser)", routes.every((f) => /getAuth(Context|User)\(\)/.test(read(f))), routes.filter((f) => !/getAuth(Context|User)\(\)/.test(read(f))).join(", "));

// ------------------------------------------------------------------
section("4. Ruch: tylko przesunięcie i przezroczystość, a przy ograniczonych animacjach ruchu nie ma");
const css = read("app/_welcome/landing.module.css");
const keyframes = [...css.matchAll(/@keyframes\s+(\w+)\s*\{([\s\S]*?)\n\}/g)];
const animatedProps = new Set();
for (const [, , body] of keyframes) for (const prop of body.matchAll(/([a-z-]+)\s*:/g)) animatedProps.add(prop[1]);
check("klatki animacji zmieniają tylko opacity i transform", [...animatedProps].every((p) => ["opacity", "transform"].includes(p)), [...animatedProps].join(", "));
const transitionProps = [...css.matchAll(/transition:\s*([^;]+);/g)]
  .filter(([, v]) => !/^none\b/.test(v.trim()))
  .flatMap(([, v]) => v.split(/,(?![^(]*\))/).map((part) => part.trim().split(/\s+/)[0]));
check("przejścia (transition) dotyczą tylko opacity i transform", transitionProps.length > 0 && transitionProps.every((p) => ["opacity", "transform"].includes(p)), [...new Set(transitionProps)].join(", "));
check("jest wersja bez ruchu dla osób z ograniczonymi animacjami (prefers-reduced-motion)", /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important[\s\S]*transition: none !important/.test(css) && /\[data-reveal\][\s\S]*opacity: 1 !important/.test(css));
check("sterownik pojawiania się nie działa przy ograniczonych animacjach", /prefers-reduced-motion: reduce/.test(read("app/_welcome/reveal-controller.tsx")));
check("nic nie miga: żadna animacja nie używa przebiegu na przemian (steps, blink)", !/steps\(|blink/.test(css));
check("kolory strony pochodzą ze zmiennych --brand-* z globals.css (bez własnych kolorów szesnastkowych w pliku strony)", !/#[0-9a-fA-F]{3,8}\b/.test(css.replace(/#000\b/g, "")), (css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).filter((c) => c !== "#000").join(", "));
const globals = read("app/globals.css");
check("zmienne kolorów marki (granat i żółty akcent) są w jednym miejscu: app/globals.css", /--brand-navy-950/.test(globals) && /--brand-yellow:/.test(globals) && !/--brand-yellow:/.test(css));

// ------------------------------------------------------------------
section("5. Rolka /rolka: 15 sekund, publiczna, bez danych");
const reel = await import(new URL("../app/rolka/content.ts", import.meta.url));
const reelAll = reel.reelTexts("moj-agent.example.pl").join("\n");
check("rolka trwa 15 sekund, a pasek czasu w CSS też", reel.REEL_SECONDS === 15 && /animation: progress 15s linear both/.test(read("app/rolka/rolka.module.css")));
check("rolka ma trzy rzeczy i problem jednym zdaniem", reel.THINGS.length === 3 && !/[.?]\s+\S/.test(reel.PROBLEM_SENTENCE), reel.PROBLEM_SENTENCE);
check("teksty rolki: bez wykrzykników, żargonu i obietnic", !reelAll.includes("!") && !/\b(token\w*|prompt\w*|api|llm|webhook\w*|cron\w*)\b/i.test(reelAll) && !/(gwarantuj\w*|na pewno|zawsze|nigdy|natychmiast|najlepsz\w*)/i.test(reelAll));
check("adres z NEXT_PUBLIC_SITE_URL; bez zmiennej albo przy złej wartości sama nazwa", reel.siteAddress("https://moj-agent.example.pl/") === "moj-agent.example.pl" && reel.siteAddress(undefined) === null && reel.siteAddress("to nie adres") === null && reel.siteAddress("javascript:alert(1)") === null);
check("rolka nie importuje modelu, bazy ani logowania i nie robi zapytań", ["app/rolka/content.ts", "app/rolka/reel.tsx", "app/rolka/page.tsx"].every((f) => !forbidden.test(code(f)) && !/fetch\(/.test(code(f))));
check("klawisz R i kliknięcie odtwarzają od początku", /event\.key === "r" \|\| event\.key === "R"/.test(read("app/rolka/reel.tsx")) && /onClick=\{replay\}/.test(read("app/rolka/reel.tsx")));
check("w proxy wyjęta spod logowania jest tylko dokładna ścieżka /rolka", /const isReel = path === "\/rolka"/.test(proxy) && /!isHome && !isReel\) \{/.test(proxy));
check("do rolki nie ma linku w menu ani w aplikacji", !/\/rolka/.test(read("app/workspace.tsx")) && !/\/rolka/.test(read("app/_welcome/landing.tsx")));
const reelCss = read("app/rolka/rolka.module.css");
const reelProps = new Set();
for (const [, , body] of [...reelCss.matchAll(/@keyframes\s+(\w+)\s*\{([\s\S]*?)\n\}/g)]) for (const p of body.matchAll(/([a-z-]+)\s*:/g)) reelProps.add(p[1]);
check("rolka animuje tylko opacity i transform", [...reelProps].every((p) => ["opacity", "transform"].includes(p)), [...reelProps].join(", "));
check("rolka bez własnych kolorów szesnastkowych", !/#[0-9a-fA-F]{3,8}\b/.test(reelCss));

console.log(`\n${failures === 0 ? "WSZYSTKIE TESTY STRONY POWITALNEJ PRZESZŁY" : `BŁĘDY: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
