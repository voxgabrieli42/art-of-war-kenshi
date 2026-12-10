// Part of plugin.cpp, inside its namespace: what the network thread does for Crimson Caravan. It tells the server what the character owns,
// makes the handovers between the saved game and the depot, and passes on what the player orders in the Trade tab.

bool swapping() { std::lock_guard<std::mutex> l(g_gameLock); return g_swap != Swap::None; }
std::string plainName(const std::string& player) { std::string n; for (char c : player) if (c >= 32 && c < 127) n += c; return n; } // as the game server cleans it

kenshi::Answer tell(const std::string& host, const std::string& port, const std::string& name, const J& what) {
  const std::string body = J{{"name", name}, {"do", what}}.dump(-1, ' ', false, J::error_handler_t::replace); const Reply r = http(host, port, "/v1/trade", "Authorization: Bearer " + keyFor(host + ":" + port) + "\r\n", &body);
  kenshi::Answer a; a.data = J::parse(r.body, nullptr, false); a.reached = r.status > 0 && r.status != 429 && r.status < 500 && a.data.is_object(); if (r.status != 200) { a.code = detail::str(a.data, "code"); a.error = detail::str(a.data, "error"); if (a.error.empty()) a.error = r.error.empty() ? "the server said " + std::to_string(r.status) : r.error; } return a;
}
const kenshi::Catalogue& things() { // read once, when it is first needed
  static kenshi::Catalogue c; static bool tried = false; if (!tried) { tried = true; const auto t0 = Clock::now(); try { c = kenshi::gameData(".", [](const std::string& s) { say("game data: %s", s.c_str()); }); } catch (const std::exception& e) { say("game data: %s", e.what()); } say("game data: %d kinds in %d ms", int(c.size()), int(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - t0).count())); } return c;
}
kenshi::Handover journal(const std::string& host, const std::string& port, const std::string& save) { std::string s = host + "-" + port; for (char& c : s) if (!std::isalnum(static_cast<unsigned char>(c)) && c != '.' && c != '-') c = '_'; return kenshi::Handover(kenshi::fs::path(appData()) / "aow-trade" / s, save, [](const std::string& t) { say("handover: %s", t.c_str()); }); }
std::set<std::string> others(const J& d) { std::set<std::string> o; for (const J& p : detail::at(d, "people")) o.insert(detail::str(p, "name")); o.erase(detail::str(detail::at(d, "you"), "name")); return o; } // other players' characters
J look(const std::string& host, const std::string& port, const std::string& name, Trade* t = nullptr) {
  const Reply r = http(host, port, "/v1/trade?name=" + asQuery(name), "Authorization: Bearer " + keyFor(host + ":" + port) + "\r\n"); const J d = J::parse(r.body, nullptr, false); if (r.status == 200 && d.is_object()) return d;
  if (t) { t->code = detail::str(d, "code"); t->error = detail::str(d, "error"); if (t->error.empty() || (r.status == 404 && t->code.empty())) t->error = r.error.empty() ? "the server said " + std::to_string(r.status) : r.error; } return nullptr;
}
void report(const std::string& host, const std::string& port, const std::string& name, const J& d, const std::string& dir) { // what the character owns, as last saved
  kenshi::SavedGame game(dir, things(), others(d)); const kenshi::Stock s = game.stock(); J o = kenshi::stockJson(detail::integer(detail::at(d, "you"), "id"), s); o["base"] = kenshi::baseJson(game.base()); o["at"] = kenshi::atJson(game.base()); const auto a = tell(host, port, name, o); say("inventory: %lld cats, %d things%s%s", (long long)s.cats, int(s.goods.size()), a.ok() ? "" : ": ", a.error.c_str());
}

// The saved game is about to be loaded: the moment to change it. Whatever goes wrong, the player gets in.
void handOver(const std::string& host, const std::string& port, const std::string& name, const std::string& save) {
  try {
    const std::string dir = saveDir(save); if (dir.empty()) return;
    const kenshi::Server ask = [&](const J& o) { return tell(host, port, name, o); }; kenshi::Handover h = journal(host, port, save); if (!h.mend(dir, ask)) { say("handover: the last one is still open"); return; }
    const J d = look(host, port, name); if (!d.is_object()) return;
    if (detail::str(detail::at(d, "you"), "save") != save) return;
    if (const std::string open = detail::str(detail::at(d, "you"), "moving"); !open.empty()) { h.adopt(open); h.mend(dir, ask); }
    else if (!detail::at(detail::at(d, "you"), "put").is_null() || !detail::at(detail::at(d, "you"), "take").is_null()) { if (h.apply(dir, things(), others(d), ask)) h.finish(ask); }
    if (const J& sp = detail::at(detail::at(d, "you"), "spawn"); sp.is_object()) { // the nation the character joined: to its capital
      const J &x = detail::at(sp, "x"), &y = detail::at(sp, "y"), &z = detail::at(sp, "z");
      if (x.is_number() && y.is_number() && z.is_number()) { const auto files = kenshi::SavedGame(dir, things(), others(d)).moveTo(x.get<float>(), y.get<float>(), z.get<float>(), others(d)); for (const auto& [f, b] : files) kenshi::spill(kenshi::fs::path(dir) / f, b); say("spawn: moved to the capital (%d files)", int(files.size())); }
      else say("spawn: nobody has stood in that capital yet; staying here");
      ask(J{{"type", "spawned"}});
    }
    report(host, port, name, d, dir);
  } catch (const std::exception& e) { say("handover: %s", e.what()); }
}

bool settled(const std::string& dir) { // nothing in it has been written for a moment
  std::error_code e; auto last = kenshi::fs::file_time_type::min(); /* not {}: that is the year 2174 */ for (const auto& f : kenshi::fs::recursive_directory_iterator(dir, e)) if (f.is_regular_file(e)) last = std::max(last, f.last_write_time(e)); return !e && kenshi::fs::file_time_type::clock::now() - last > std::chrono::seconds(3);
}
// The same without leaving the world. "": nothing to say yet.
std::string swapStep(const std::string& host, const std::string& port, const std::string& name, bool& ok, std::string& code) {
  Swap now; std::string save; Clock::time_point at; { std::lock_guard<std::mutex> l(g_gameLock); now = g_swap; save = g_playing; at = g_swapAt; } auto set = [](Swap s) { std::lock_guard<std::mutex> l(g_gameLock); g_swap = s; }; static std::string changed; // the saved game that was changed and has to be loaded
  const kenshi::Server ask = [&](const J& o) { return tell(host, port, name, o); }; ok = false; Words t; t.es = spanish();
  if (now == Swap::Loaded) { if (!changed.empty()) { kenshi::Handover h = journal(host, port, changed); h.finish(ask); } changed.clear(); set(Swap::None); ok = true; return t("Handover made.", "Entrega hecha."); }
  if (now == Swap::Failed) { if (!changed.empty()) { kenshi::Handover h = journal(host, port, changed); h.undo(saveDir(changed)); h.finish(ask); } changed.clear(); set(Swap::None); code = "not_now"; return "the game cannot do that now"; }
  if (now != Swap::Saved) return {};
  const std::string dir = saveDir(save); if (dir.empty() || Clock::now() - at > std::chrono::seconds(90)) { set(Swap::None); code = "not_saved"; return "save the game once first"; }
  if (Clock::now() - at < std::chrono::seconds(3) || !settled(dir)) return {};
  { std::lock_guard<std::mutex> l(g_gameLock); if (g_swap != Swap::Saved) return {}; g_swap = Swap::Editing; }
  bool did = false; std::string why; try { kenshi::Handover h = journal(host, port, save); if (h.mend(dir, ask)) { const J d = look(host, port, name); if (detail::str(detail::at(d, "you"), "save") == save) did = h.apply(dir, things(), others(d), ask); } } catch (const std::exception& e) { why = e.what(); say("handover: %s", e.what()); }
  if (!did) { set(Swap::None); code = "nothing"; return why.empty() ? t("Nothing changed hands.", "No ha cambiado nada de manos.") : why; }
  changed = save; set(Swap::Load); return {};
}

bool copy(const std::string& text) { // to the clipboard, for Discord; Proton passes it on to the desktop
  if (text.empty() || text.size() > 64 || !OpenClipboard(nullptr)) return false;
  bool ok = false; if (HGLOBAL m = GlobalAlloc(GMEM_MOVEABLE, (text.size() + 1) * sizeof(wchar_t))) {
    if (auto* p = static_cast<wchar_t*>(GlobalLock(m))) { for (size_t i = 0; i < text.size(); i++) p[i] = wchar_t(static_cast<unsigned char>(text[i])); p[text.size()] = 0; GlobalUnlock(m); ok = EmptyClipboard() && SetClipboardData(CF_UNICODETEXT, m); }
    if (!ok) GlobalFree(m);
  }
  CloseClipboard(); return ok;
}

Courier courier() { // the player's goods on the road, for Discord
  static int64_t due = 0; Courier c; std::lock_guard<std::mutex> l(g_lock); const J& s = detail::at(g_trade.data, "shipments"); if (!s.is_array() || s.empty()) { due = 0; return c; }
  const J& q = s[0]; c.back = detail::integer(q, "leg") > 0; c.hiver = detail::str(q, "hiver"); c.to = detail::str(q, "to"); const J& left = detail::at(q, c.back ? "secondsBack" : "secondsThere"); if (!left.is_number()) return c;
  static Clock::time_point heard; static int no = -1; if (no != g_tradeNo) { no = g_tradeNo; heard = Clock::now(); } const int64_t end = int64_t(std::time(nullptr)) + int64_t(left.get<double>()) - std::chrono::duration_cast<std::chrono::seconds>(Clock::now() - heard).count(); if (std::llabs(end - due) > 15) due = end; // the estimate trembles a little; Discord should not
  c.due = due; return c;
}

// Orders to the caravan, then how everything stands. Between visits to the tab it looks now and then, for the map and for Discord.
void tradeStep(const std::string& host, const std::string& port, const std::string& player) {
  static Clock::time_point at, told; static std::string for_, season; static std::shared_ptr<const J> goods; const std::string name = plainName(player); if (name.empty()) return;
  const bool swap = swapping(); std::deque<std::string> ask; { std::lock_guard<std::mutex> l(g_lock); ask.swap(g_deals); } Trade now; { std::lock_guard<std::mutex> l(g_lock); now.reply = g_trade.reply; now.ok = g_trade.ok; now.answer = g_trade.answer; now.code = g_trade.code; }
  const Game g = gameNow(); std::string playing; Clock::time_point saved; { std::lock_guard<std::mutex> l(g_gameLock); playing = g_playing; saved = g_savedAt; }
  if (ask.empty() && !swap && !(g_open && g_wantsTrade) && Clock::now() - at < std::chrono::seconds(20)) return;
  at = Clock::now(); const std::string server = host + ":" + port + "/" + name; if (server != for_) { for_ = server; goods = nullptr; season.clear(); }
  for (const std::string& o : ask) { const J j = J::parse(o); const auto a = tell(host, port, name, j); now.reply++; now.ok = a.ok(); now.code = a.code; now.answer = a.error; if (a.ok() && detail::str(j, "type") == "link") { now.answer = detail::str(a.data, "code"); now.code = copy(now.answer) ? "link_copied" : "link"; } else if (a.ok() && detail::str(j, "type") == "talk") { now.answer = detail::str(a.data, "reply"); now.code = "talk"; } say("trade %s: %s", detail::str(j, "type").c_str(), a.ok() ? "done" : a.error.c_str()); if (!a.reached) break; }
  if (swap) { bool ok; std::string code; const std::string text = swapStep(host, port, name, ok, code); if (!text.empty()) { now.reply++; now.ok = ok; now.answer = text; now.code = ok ? "" : code; } }
  Trade seen; now.data = look(host, port, name, &seen); now.known = now.data.is_object(); if (!now.known) { now.error = seen.error; if (ask.empty() && !swap) now.code = seen.code; }
  if (now.known) {
    const std::string mine = detail::str(detail::at(now.data, "you"), "save");
    if (const std::string s = std::to_string(detail::integer(now.data, "season")) + detail::str(now.data, "season"); (!goods || s != season) && (g_wantsTrade || !playing.empty())) { // what there is in the world: the first player's game tells the server
      auto fetch = [&] { const Reply r = http(host, port, "/v1/goods?name=" + asQuery(name), "Authorization: Bearer " + keyFor(host + ":" + port) + "\r\n"); const J d = J::parse(r.body, nullptr, false); return r.status == 200 && d.is_object() ? detail::at(d, "goods") : J(); }; J all = fetch();
      if (all.is_array()) { std::set<std::string> known; for (const J& q : all) if (detail::at(q, "type").is_number()) known.insert(detail::str(q, "sid")); /* a kind without its type is told again */ J more = J::array(); auto flush = [&] { if (!more.empty()) tell(host, port, name, {{"type", "goods"}, {"goods", more}}); more = J::array(); }; bool any = false;
        for (const auto& [sid, k] : things()) if (kenshi::isGoods(k.type) && k.w > 0 && k.h > 0 && !k.name.empty() && !known.count(sid)) { more.push_back({{"sid", sid}, {"name", k.name.substr(0, 60)}, {"value", std::clamp(k.value, 0, 200000)}, {"type", k.type}}); any = true; if (more.size() >= 2000) flush(); }
        flush(); if (any) all = fetch(); if (all.is_array()) { goods = std::make_shared<const J>(std::move(all)); season = s; say("goods: %d kinds", int(goods->size())); } }
    }
    if (!playing.empty() && playing == mine && g.savedAgo >= 5 && saved != told && !swapping()) if (const std::string dir = saveDir(mine); !dir.empty() && settled(dir)) { told = saved; try { report(host, port, name, now.data, dir); kenshi::Handover h = journal(host, port, mine); if (h.open()) h.finish([&](const J& o) { return tell(host, port, name, o); }); } catch (const std::exception& e) { say("inventory: %s", e.what()); } } // after every save
  }
  if (now.known && (g_wantsTrade || !playing.empty())) { // the pictures of the goods on show, from the game's own files
    static std::shared_ptr<const std::map<std::string, std::string>> icons; auto m = std::make_shared<std::map<std::string, std::string>>(); const J &y = detail::at(now.data, "you"), &k = detail::at(now.data, "keeper"); const auto& all = things();
    for (const J* l : {&detail::at(y, "depot"), &detail::at(y, "has"), &detail::at(k, "goods")}) if (l->is_array()) for (const J& g : *l) { const std::string sid = detail::str(g, "sid"); if (m->count(sid)) continue; if (const auto i = all.find(sid); i != all.end() && !i->second.icon.empty()) (*m)[sid] = i->second.icon; }
    if (!icons || *icons != *m) icons = std::move(m);
    now.icons = icons;
  }
  now.goods = goods; { std::lock_guard<std::mutex> l(g_lock); g_trade = std::move(now); g_tradeNo++; g_dirty = true; } g_wake.notify_one();
}

// ── the chat: what players say, in the game or on the map ──
// Asked for every 3 seconds while the map is open, every 15 when not: the pill in the footer counts what is new.
void chatStep(const std::string& host, const std::string& port, const std::string& player) {
  static Clock::time_point at; static int seq = 0; static std::string for_; static Chat now;
  const std::string name = plainName(player); if (name.empty()) return;
  std::deque<std::string> says; { std::lock_guard<std::mutex> l(g_lock); says.swap(g_says); }
  if (says.empty() && Clock::now() - at < std::chrono::seconds(g_open ? 3 : 15)) return;
  at = Clock::now(); const std::string server = host + ":" + port + "/" + name, auth = "Authorization: Bearer " + keyFor(host + ":" + port) + "\r\n";
  if (server != for_) { for_ = server; seq = 0; now = Chat(); }
  std::string error, code; bool changed = false;
  auto failed = [&](const Reply& r) { const J d = J::parse(r.body, nullptr, false); code = detail::str(d, "code"); error = detail::str(d, "error"); if (error.empty()) error = r.error.empty() ? "the server said " + std::to_string(r.status) : r.error; };
  for (const std::string& t : says) { const std::string body = J{{"name", name}, {"text", t}}.dump(-1, ' ', false, J::error_handler_t::replace); const Reply r = http(host, port, "/v1/chat", auth, &body); if (r.status != 200) failed(r); }
  for (int tries = 0; tries < 2; tries++) {
    const Reply r = http(host, port, "/v1/chat?name=" + asQuery(name) + "&since=" + std::to_string(seq), auth); const J d = J::parse(r.body, nullptr, false);
    if (r.status != 200 || !d.is_object()) { if (error.empty()) failed(r); break; }
    const int top = int(detail::integer(d, "seq")); if (top < seq) { seq = 0; now.lines.clear(); changed = true; continue; } // the server started again: read it all
    for (const J& q : detail::at(d, "lines")) { ChatLine l; l.seq = int(detail::integer(q, "seq")); if (l.seq <= seq) continue; l.name = detail::str(q, "name"); l.nation = detail::str(q, "nation"); l.text = detail::str(q, "text"); l.from = detail::str(q, "from"); l.nearby = detail::at(q, "near") == true; l.mine = detail::at(q, "mine") == true; seq = l.seq; now.lines.push_back(std::move(l)); changed = true; }
    seq = std::max(seq, top); if (now.lines.size() > 100) now.lines.erase(now.lines.begin(), now.lines.end() - 100);
    break;
  }
  if (!now.known && error.empty()) changed = true;
  if (error.empty()) now.known = true;
  if (error != now.error || code != now.code) changed = true;
  now.error = error; now.code = code; if (!changed) return;
  { std::lock_guard<std::mutex> l(g_lock); g_chat = now; g_chatNo++; g_dirty = true; } g_wake.notify_one();
}
