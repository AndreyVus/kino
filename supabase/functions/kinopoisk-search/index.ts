import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-kinopoisk-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Supabase secrets are not configured" }, 500);

  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Authentication required" }, 401);

  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  const { data: userData, error: authError } = await authClient.auth.getUser(jwt);
  if (authError || !userData.user) return json({ error: "Invalid session" }, 401);

  const apiKey = req.headers.get("x-kinopoisk-key") || Deno.env.get("KINOPOISK_API_KEY");
  if (!apiKey) return json({ error: "Kinopoisk API-Key fehlt. Bitte in den Einstellungen eintragen." }, 400);

  let body: { title?: string; year?: number | string | null; movieId?: number | string | null; movieIds?: Array<number | string> };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const title = String(body.title || "").trim();
  const yearText = String(body.year ?? "").trim();
  const year = /^\d{4}$/.test(yearText) ? Number(yearText) : null;
  if (title.length < 2 || title.length > 150) return json({ error: "Titel muss 2 bis 150 Zeichen lang sein" }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: allowed, error: limitError } = await admin.rpc("consume_kinopoisk_rate_limit", {
    p_user_id: userData.user.id,
    p_interval_ms: 2000,
  });
  if (limitError) return json({ error: "Rate-Limit konnte nicht geprüft werden" }, 500);
  if (!allowed) return json({ error: "Bitte mindestens 2 Sekunden zwischen Suchanfragen warten." }, 429);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    let docs: any[] = [];
    let chosen: any = null;
    const suppliedIds = Array.isArray(body.movieIds)
      ? [...new Set(body.movieIds.map((value) => Number(value)).filter((value) => Number.isSafeInteger(value) && value > 0))]
      : [];
    const movieId = Number(body.movieId);

    if (suppliedIds.length) {
      chosen = { id: suppliedIds[0] };
    } else if (Number.isSafeInteger(movieId) && movieId > 0) {
      chosen = { id: movieId };
    } else {
      const searchQuery = year ? `${title} ${year}` : title;
      const searchUrl = "https://api.kinopoisk.dev/v1.4/movie/search?query=" + encodeURIComponent(searchQuery) + "&page=1&limit=10";
      const searchRes = await fetch(searchUrl, {
        headers: { "X-API-KEY": apiKey, Accept: "application/json" },
        signal: controller.signal,
      });
      if (!searchRes.ok) {
        const details = (await searchRes.text()).slice(0, 250);
        return json({ error: "Kinopoisk API HTTP " + searchRes.status, details }, searchRes.status === 429 ? 429 : 502);
      }
      const searchData = await searchRes.json();
      docs = Array.isArray(searchData.docs) ? searchData.docs : [];
      if (!docs.length) return json({ movie: null, results: [] });

      const normalized = (value: string) => value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const wanted = normalized(title);
      const titleMatches = (m: any) => {
        const variants = [
          m.name,
          m.alternativeName,
          ...(Array.isArray(m.names) ? m.names.map((item: any) => item?.name) : []),
        ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);

        return variants.some((value) => {
          const candidate = normalized(value);
          return candidate === wanted || candidate.startsWith(wanted + " ") || wanted.startsWith(candidate + " ");
        });
      };

      chosen = year
        ? docs.find((m: any) => Number(m.year) === year && titleMatches(m))
        : docs.find(titleMatches) || docs[0];
    }

    if (!chosen) {
      return json({
        movie: null,
        results: docs.map((m: any) => ({ id: m.id, name: m.name, alternativeName: m.alternativeName, year: m.year })),
        error: year
          ? `Kein passender Film "${title}" aus dem Jahr ${year} gefunden.`
          : "Kein passender Film gefunden.",
      });
    }

    const candidateIds = Array.isArray(body.movieIds)
      ? [...new Set(body.movieIds.map((value) => Number(value)).filter((value) => Number.isSafeInteger(value) && value > 0))]
      : [Number(chosen.id)].filter((value) => Number.isSafeInteger(value) && value > 0);

    let movie: any = null;
    let lastDetailStatus = 0;
    for (const candidateId of candidateIds.slice(0, 8)) {
      const detailRes = await fetch("https://api.kinopoisk.dev/v1.4/movie/" + encodeURIComponent(String(candidateId)), {
        headers: { "X-API-KEY": apiKey, Accept: "application/json" },
        signal: controller.signal,
      });
      if (!detailRes.ok) {
        lastDetailStatus = detailRes.status;
        continue;
      }
      const candidate = await detailRes.json();
      if (year && Number(candidate.year) !== year) continue;
      movie = candidate;
      break;
    }

    if (!movie) {
      // Fehlgeschlagene Abrufe (z.B. falscher Key, Limit) nicht als "falsches Jahr" melden
      if (lastDetailStatus) {
        return json({ error: "Kinopoisk-Details HTTP " + lastDetailStatus }, lastDetailStatus === 429 ? 429 : 502);
      }
      return json({
        movie: null,
        error: year
          ? `Kein Kinopoisk-Treffer aus dem Jahr ${year} gefunden. Bitte Suchergebnis prüfen.`
          : "Kein gültiger Kinopoisk-Film gefunden.",
      });
    }

    const directors = (movie.persons || [])
      .filter((p: any) => p.enProfession === "director" || /режисс/i.test(p.profession || ""))
      .map((p: any) => p.name)
      .filter(Boolean);

    return json({
      movie: {
        id: movie.id,
        name: movie.name,
        alternativeName: movie.alternativeName,
        year: movie.year,
        director: directors,
        genres: movie.genres || [],
        rating: movie.rating || {},
      },
      results: docs.map((m: any) => ({ id: m.id, name: m.name, year: m.year })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return json({ error: message === "The operation was aborted." ? "Kinopoisk API Timeout" : message }, 502);
  } finally {
    clearTimeout(timeout);
  }
});
