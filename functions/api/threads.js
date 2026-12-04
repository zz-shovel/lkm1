export async function onRequest(context) {
  const token = context.env.THREADS_TOKEN;
  if (!token) {
    return new Response(JSON.stringify({ error: "THREADS_TOKEN が設定されていません" }), {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }

  try {
    const url = "https://threads.net" + token;
    const res = await fetch(url);
    const data = await res.json();

    return new Response(JSON.stringify(data, null, 2), {
      status: res.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=300"
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }
}
