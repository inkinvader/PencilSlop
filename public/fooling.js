// PENCILSLOP Most Fooling gallery: the images that fooled the largest share of
// players. The server shows an image only if this device has seen it in a game
// (gallery.seen, kept by gallery.js); the rest stay behind closed curtains.

$("fooling-btn").addEventListener("click", openFooling);
$("fooling-close").addEventListener("click", closeFooling);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("fooling").hidden) closeFooling();
});

async function openFooling() {
  $("start").hidden = true;
  $("fooling").hidden = false;
  $("fooling").scrollTop = 0;
  $("fooling-found").textContent = "Opening the gallery…";
  $("fooling-wall").replaceChildren();
  const data = await fetch("/api/fooling", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ seen: [...gallery.seen] }),
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!data) {
    $("fooling-found").textContent = "Couldn't open the gallery. Try again.";
    return;
  }
  $("fooling-found").textContent = `${data.found} of ${data.entries.length} found`;
  $("fooling-wall").replaceChildren(...data.entries.map(foolingTile));
  $("fooling-close").focus({ preventScroll: true });
}

function closeFooling() {
  $("fooling").hidden = true;
  $("start").hidden = false;
  $("fooling-btn").focus({ preventScroll: true });
}

// One framed tile: the image and its label once found, closed curtains before.
function foolingTile(entry) {
  const tile = el("li", "fool-tile");
  const frame = el("div", "fool-frame");
  frame.append(el("span", "fool-rank", `#${entry.rank}`));
  const meta = el("div", "fool-meta");

  if (entry.unlocked) {
    tile.classList.add(entry.isAI ? "is-ai" : "is-human");
    const img = el("img");
    img.src = entry.image;
    img.loading = "lazy";
    img.alt = entry.isAI ? "AI-generated image" : `${entry.title}, ${entry.artist}`;
    frame.append(img);
    meta.append(el("span", "verdict-tag", entry.isAI ? "AI-generated" : "Human-made"));
    if (!entry.isAI) meta.append(el("i", "", entry.title), document.createElement("br"), entry.artist);
  } else {
    const curtain = el("div", "curtain");
    curtain.append(el("span", "drape drape-l"), el("span", "drape drape-r"));
    frame.append(curtain);
    frame.setAttribute("role", "img");
    frame.setAttribute("aria-label", "Not found yet");
    meta.textContent = "Not found yet";
  }
  tile.append(frame, el("span", "fool-pct", `${entry.fooledPct}% of ${entry.votes} fooled`), meta);
  tile.title = `${entry.fooledPct}% of ${entry.votes} players were fooled`;
  return tile;
}
