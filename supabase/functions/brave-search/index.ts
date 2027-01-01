import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Proxy für die Brave Search API. Der Key kommt aus dem Header x-brave-key (settings.html),
// sonst aus dem Secret BRAVE_API_KEY (Supabase Dashboard -> Edge Functions -> Secrets).
Deno.serve(async (req: Request) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-brave-key',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const key = req.headers.get('x-brave-key') || Deno.env.get('BRAVE_API_KEY');
  if (!key) {
    return new Response(JSON.stringify({ error: 'BRAVE_API_KEY is not set' }), {
      status: 500, headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  const q = new URL(req.url).searchParams.get('q');
  if (!q || !q.trim()) {
    return new Response(JSON.stringify({ error: 'Missing query parameter q' }), {
      status: 400, headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  const url = 'https://api.search.brave.com/res/v1/web/search?q=' + encodeURIComponent(q) + '&count=5';
  const res = await fetch(url, {
    headers: {
      'Accept': 'application/json',
      'Accept-Encoding': 'gzip',
      'X-Subscription-Token': key,
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return new Response(JSON.stringify({ error: 'Brave API HTTP ' + res.status, detail: text.slice(0, 300) }), {
      status: 502, headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  const data = await res.json();
  const results = (data.web?.results ?? []).map((r: any) => ({
    title: r.title,
    url: r.url,
    description: r.description,
  }));
  return new Response(JSON.stringify({ results }), {
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
});
