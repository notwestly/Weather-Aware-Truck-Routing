// Vercel only. Render serves the same paths directly from Django.
export default {
  async fetch(request) {
    const origin = process.env.ROUTECAST_ORIGIN?.trim().replace(/\/$/, "");
    if (!origin || !/^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin)) {
      return Response.json(
        {
          error:
            "Set ROUTECAST_ORIGIN to the Render HTTPS URL in Vercel and redeploy.",
        },
        { status: 503 },
      );
    }

    const params = new URL(request.url).searchParams;
    const endpoint = params.get("endpoint");
    const id = params.get("id");
    let path;
    if (endpoint === "corridor" && /^[a-f0-9]{32}$/.test(id || "")) {
      path = `plans/${id}/corridor`;
    } else if (["search", "health", "plan"].includes(endpoint)) {
      path = endpoint;
    } else {
      return Response.json({ error: "Unknown endpoint." }, { status: 404 });
    }
    const method = endpoint === "plan" ? "POST" : "GET";
    if (request.method !== method)
      return Response.json({ error: "Method not allowed." }, { status: 405 });
    const target = new URL(`/api/${path}`, origin);
    if (endpoint === "search")
      target.searchParams.set("q", params.get("q") || "");
    try {
      const upstream = await fetch(target, {
        method,
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: method === "POST" ? await request.text() : undefined,
      });
      if (!upstream.headers.get("content-type")?.includes("application/json"))
        throw new Error("Backend unavailable");
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return Response.json(
        { error: "The routing service is unavailable. Try again shortly." },
        { status: 502 },
      );
    }
  },
};
