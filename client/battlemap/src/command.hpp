// Command: the player's armies and their units, directed on the map. Government: the court, edicts, treasury, colonies and the nations around.
// Both draw what /v1/realm says. An order is a small JSON object; when something is missing in it (who, where, how much) a dialog asks for it.
// Only orders the server lists in you.may get a button, and the server checks every order again.
#pragma once
#include <deque>
#include "ui.hpp"
#include "words.hpp"

namespace aow {

using J = nlohmann::json;
struct Realm { bool known = false; std::string error; J data; int reply = 0; bool ok = false; std::string answer; }; // reply counts the answers to orders

class RealmUi : public MapUi {
 public:
  std::vector<std::string> orders; // what Action::Order asks the server for, as JSON

  bool asking() const { return !ask.empty(); }
  // for preview.cpp
  void page(int i) { sub = i; }
  void about(int p) { person = p; }
  void all() { units_.clear(); for (const J& a : list(realm.data, "armies")) armies_.insert(id(a)); }
  std::vector<std::pair<int, int>> areas() const { std::vector<std::pair<int, int>> o; for (const Hit& h : hits) if (h.f) o.push_back({h.r.x + h.r.w / 2, h.r.y + h.r.h / 2}); return o; }
  void unit(int n) { units_.clear(); if (armies_.size() == 1) if (const J* a = army(*armies_.begin())) for (const J& q : list(*a, "units")) if (n-- > 0) units_.insert(id(q)); } // the first n units of the chosen army
  Action first() { return ask.empty() ? Action::None : now.options.empty() ? (cancel(), Action::None) : answer(now.options[0].value); } // the first answer of a dialog
  bool wantsRealm() const { return tab == COMMAND || tab == REALM; }
  void setRealm(const Realm& r) {
    if (r.reply != realm.reply) { busy = ours = false; note = r.ok ? t("Order given.", "Orden dada.") : RealmWords(t).refusal(r.answer); good = r.ok; if (r.ok && !r.answer.empty()) note = r.answer; }
    realm = r; if (!realm.data.is_object()) realm.known = false;
    std::set<int> have, parts; for (const J& a : list(realm.data, "armies")) { have.insert(id(a)); if (armies_.count(id(a))) for (const J& x : list(a, "units")) parts.insert(id(x)); }
    keep(armies_, have); keep(units_, parts);
  }

  Action command(int x, int y) override { // the right button: the chosen armies go there
    move(x, y); if (modal() || tab != COMMAND || !world || !mapR.has(x, y) || armies_.empty()) return Action::None;
    const int to = target(); if (to < 0) return Action::None;
    std::vector<J> o; for (const int a : armies_) if (const J* q = army(a); q && detail::at(*q, "yours") == true && detail::integer(*q, "site", -1) != to) o.push_back({{"type", "march_army"}, {"army", a}, {"to", to}});
    if (const Faction* f = neutral(to); f && !o.empty()) { // armies only cross free land and the land of allies and enemies
      if (!can("declare_war")) { good = false; busy = false; note = t("You are at peace with them, and only the ruler declares war.", "Estáis en paz, y solo quien gobierna declara la guerra."); return Action::None; }
      const Action a = start({{"type", "declare_war"}, {"faction", f->id}}, {among("", t("You are at peace with ", "Estáis en paz con ") + f->name + t(". Declare war and march?", ". ¿Declarar la guerra y marchar?"), {{t("Yes: war", "Sí: guerra"), "", nullptr}})}); then = o; return a;
    }
    return send(o);
  }
  void wheel(int x, int y, int steps) override {
    for (size_t i = panes.size(); i-- > 0;) if (panes[i].r.has(x, y)) { scroll[panes[i].id] = std::clamp(scroll[panes[i].id] - steps * u(90), 0, panes[i].most); return; }
    if (!ask.empty()) return;
    MapUi::wheel(x, y, steps);
  }
  Action key(Key k) override {
    if (!ask.empty()) {
      if (k == Key::Escape) { cancel(); return Action::None; }
      if (field == 3 && k == Key::Enter) return write();
      return field == 3 ? MapUi::key(k) : Action::None;
    }
    if (tab == COMMAND && k >= Key::Digit && !typing()) { const size_t n = size_t(int(k) - int(Key::Digit)); const auto& l = list(realm.data, "armies"); if (n < l.size()) { choose(id(l[n]), false); look(l[n]); } return Action::None; }
    if (k >= Key::Digit) return Action::None;
    return MapUi::key(k);
  }

 protected:
  struct Option { std::string text, more; J value; }; // a null value: leave the question out of the order
  struct Question { std::string title, key; std::vector<Option> options; bool text = false; std::string hint; bool skip = false; }; // skip: an earlier answer has settled it
  using Ask = std::function<Question(const J&)>; // made when its turn comes: it may depend on the answers before it
  struct Pane { Rect r; int id, most; };

  Realm realm; std::set<int> armies_, units_; int sub = 0, person = -1, nation = -1; bool busy = false, good = true, ours = false; std::string note; // ours: the note is about trade
  Action kind = Action::Order; std::function<Action(const J&)> local; // who gets the orders; what to do with the answers instead of sending them
  J draft; std::vector<J> then; std::deque<Ask> ask; Question now; std::vector<Pane> panes; std::map<int, int> scroll;

  // ── reading the realm: every access checks the type, so odd data only leaves a gap ──
  static const J& list(const J& o, const char* k) { static const J none = J::array(); const J& v = detail::at(o, k); return v.is_array() ? v : none; }
  static int id(const J& o) { return detail::integer(o, "id", -1); }
  static int num(const J& o, const char* k) { return detail::integer(o, k); }
  static std::string str(const J& o, const char* k) { return detail::str(o, k); }
  static bool is(const J& o, const char* k) { return detail::at(o, k) == true; }
  static bool has(const J& o, const char* k) { const J& v = detail::at(o, k); return !v.is_null() && !(v.is_string() && v.get_ref<const std::string&>().empty()); }
  static void keep(std::set<int>& s, const std::set<int>& have) { for (auto i = s.begin(); i != s.end();) i = have.count(*i) ? std::next(i) : s.erase(i); }
  const J& part(const char* k) const { return detail::at(realm.data, k); }
  const J* find(const char* k, int i) const { for (const J& o : list(realm.data, k)) if (id(o) == i) return &o; return nullptr; }
  const J* army(int i) const { return find("armies", i); }
  bool can(const char* order) const { for (const J& o : list(part("you"), "may")) if (o == order) return true; return false; }
  std::string place(int i) const { const Site* s = world ? world->site(i) : nullptr; return s ? s->name : "?"; }
  std::string cats(double v) const { return t.number(v) + " cats"; }
  double purse(const char* fund) const { return detail::num(part("nation"), "treasury") + detail::num(detail::at(part("empire"), "funds"), fund); }
  RealmWords words() const { return RealmWords(t); }

  // ── orders ──
  Action send(const std::vector<J>& o) { if (o.empty()) return Action::None; orders.clear(); for (const J& q : o) if (orders.size() < 16) orders.push_back(q.dump(-1, ' ', false, J::error_handler_t::replace)); busy = true; note.clear(); const Action k = kind; kind = Action::Order; ours = k == Action::Trade; return k; }
  Action give(const J& o) { return send({o}); }
  Action start(const J& o, std::vector<Ask> q) { kind = Action::Order; local = nullptr; draft = o; then.clear(); ask.assign(q.begin(), q.end()); return next(); } // then: orders that follow this one
  Action next() { while (!ask.empty()) { now = ask.front()(draft); if (!now.skip) break; ask.pop_front(); } if (ask.empty()) { field = 0; if (local) { const auto f = std::move(local); local = nullptr; return f(draft); } std::vector<J> o{draft}; o.insert(o.end(), then.begin(), then.end()); then.clear(); return send(o); } entry.clear(); most = 160; field = now.text ? 3 : 0; scroll[90] = 0; return Action::None; }
  Action answer(const J& v) { if (!v.is_null()) draft[now.key] = v; if (!ask.empty()) ask.pop_front(); return next(); }
  Action write() { if (entry.empty()) return Action::None; if (now.key == "id" || now.key == "n" || now.key == "cats") { if (entry.size() > 9 || entry.find_first_not_of("0123456789") != std::string::npos) return Action::None; return answer(std::stoi(entry)); } return answer(entry); }
  void cancel() { ask.clear(); then.clear(); local = nullptr; kind = Action::Order; field = 0; }

  Ask who(const char* k, std::string title, std::function<bool(const J&)> fits) const {
    return [this, k, title, fits](const J&) { Question q{title, k, {}, false}; for (const J& p : list(realm.data, "people")) if (!is(p, "child") && !is(p, "jailed") && !is(p, "away") && fits(p)) q.options.push_back({str(p, "name"), line(p), id(p)}); return q; };
  }
  static bool serves(const J& p) { return str(p, "rank") != "ruler" && str(p, "house") != "empress"; }
  Ask where(const char* k, std::string title, std::function<bool(const J&)> fits, std::function<std::string(const J&)> more) const {
    return [this, k, title, fits, more](const J&) { Question q{title, k, {}, false}; for (const J& p : list(realm.data, "places")) if (fits(p)) q.options.push_back({str(p, "name"), more(p), id(p)}); return q; };
  }
  Ask gold(std::string title, const char* fund = "politics") const {
    const double have = purse(fund); return [this, title, have](const J&) { Question q{title, "amount", {}, false}; for (int v : {20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000}) if (v <= have) q.options.push_back({cats(v), "", v}); return q; };
  }
  Ask count(const char* k, std::string title, std::vector<int> n, std::function<int(const J&)> max) const { return [this, k, title, n, max](const J& d) { Question q{title, k, {}, false}; const int m = max(d); for (int v : n) if (v <= m) q.options.push_back({t.number(v), "", v}); return q; }; }
  Ask text(const char* k, std::string title) const { return [k, title](const J&) { return Question{title, k, {}, true}; }; }
  Ask among(const char* k, std::string title, std::vector<Option> o) const { return [k, title, o](const J&) { return Question{title, k, o, false}; }; }
  Ask land(const char* k, std::string title) const { // any nation of the world
    return [this, k, title](const J&) { Question q{title, k, {}, false}; if (world) for (const Faction& f : world->factions) if (f.id != num(part("nation"), "id")) q.options.push_back({f.name, t.title(f.title) + " " + f.ruler, f.id}); return q; };
  }
  std::string line(const J& p) const { return words().style(str(p, "style")) + " · " + t("skill ", "habilidad ") + std::to_string(num(p, "skill")) + " · " + t("loyalty ", "lealtad ") + std::to_string(num(p, "loyalty")); }

  // ── pieces ──
  void rows(Canvas& c, Rect r, int which, int count, int rh, const std::function<void(int, Rect)>& draw) { // a list that scrolls; nothing in it can be clicked outside of it
    if (r.h <= 0 || r.w <= 0) return;
    const int most = std::max(0, count * rh - r.h); int& at = scroll[which]; at = std::clamp(at, 0, most); panes.push_back({r, which, most}); const Rect was = bounds; bounds = r; c.clip(r);
    for (int i = std::max(0, at / std::max(1, rh)); i < count && r.y + i * rh - at < r.y + r.h; i++) draw(i, {r.x, r.y + i * rh - at, r.w - (most ? u(10) : 0), rh - u(6)});
    scrollbar(c, r, at, most); c.clipAll(); bounds = was;
  }
  void card(Canvas& c, Rect r, bool sel) { c.round(r, float(u(8)), rgb(sel ? 0x52201B : over(r) ? 0x361A17 : CARD)); if (sel) c.outline(r, float(u(8)), rgb(GREEN), 1.6f * s); }
  bool small(Canvas& c, Rect r, const std::string& text, bool on, std::function<Action()> f) { c.round(r, float(u(6)), rgb(on ? (over(r) ? BLOOD_HI : BLOOD) : over(r) ? 0x63261F : 0x4A1D19)); if (on) c.outline(r, float(u(6)), rgb(GOLD, 0.55f), 1.f); c.textMid(r, c.ellipsis(text, u(12), r.w - u(8), true), u(12), rgb(TEXT), true); hit(r, std::move(f)); return over(r); }
  struct Do { std::string text; std::function<Action()> f; bool main = false; };
  int buttons(Canvas& c, Rect r, const std::vector<Do>& l, int cols) { const int g = u(6), h = u(30), w = (r.w - (cols - 1) * g) / cols; for (size_t i = 0; i < l.size(); i++) small(c, {r.x + int(i) % cols * (w + g), r.y + int(i) / cols * (h + g), w, h}, l[i].text, l[i].main, l[i].f); return (int(l.size()) + cols - 1) / cols * (h + g); }
  void head(Canvas& c, int x, int y, const std::string& text) { c.text(x, y, text, u(11), rgb(DIM), true); }
  void fact(Canvas& c, int x, int w, int& y, const std::string& k, const std::string& v, uint32_t col = 0xE8EDF2) { c.text(x, y, c.ellipsis(k, u(13), w - c.textWidth(v, u(13), true) - u(8)), u(13), rgb(DIM)); c.textRight(x + w, y, v, u(13), rgb(col), true); y += u(22); }
  int para(Canvas& c, int x, int y, int w, const std::string& text, uint32_t col = 0x8D9AA8, int size = 13, size_t lines = 4) { for (const std::string& l : c.wrap(text, u(float(size)), w, lines)) { c.text(x, y, l, u(float(size)), rgb(col)); y += u(size * 1.45f); } return y; }
  static uint32_t mood(int v) { return v >= 60 ? GREEN : v >= 35 ? GOLD : RED; }
  bool absent(Canvas& c, Rect b) { // no nation, or no answer yet
    if (realm.known) return false;
    const std::string e = realm.error; message(c, b, e.empty() ? t("Asking the server…", "Consultando al servidor…") : t("There is nothing to command yet", "Aún no hay nada que mandar"), {e.empty() ? "" : words().refusal(e), e.empty() ? "" : t("Join or found a nation in the Play tab.", "Únete a una nación o funda la tuya en la pestaña Jugar.")}); return true;
  }
  void status(Canvas& c, Rect r) { if (ours != (tab == TRADE)) return; if (busy) c.textMid(r, t("Sending the order…", "Enviando la orden…"), u(13), rgb(DIM)); else if (!note.empty()) { const auto l = c.wrap(note, u(13), r.w - u(16), 2, true); for (size_t i = 0; i < l.size(); i++) c.textMid({r.x, r.y + int(i) * u(18), r.w, l.size() > 1 ? u(18) : r.h}, l[i], u(13), rgb(good ? GREEN : RED), true); } }

  // ── the dialog ──
  bool modal() const override { return !ask.empty(); }
  void over_(Canvas& c) override {
    if (ask.empty()) return;
    covered = false; hits.clear(); panes.clear(); bounds = {0, 0, W, H}; hit(bounds, [this] { cancel(); return Action::None; }); c.fill({0, 0, W, H}, rgb(0x05080B, 0.72f));
    const int rh = u(52), w = std::min(u(560), W - u(40)), n = int(now.options.size()), lines = int(c.wrap(now.title, u(18), w - u(40), 2, true).size()), top = u(22) + lines * u(26); const Rect p{(W - w) / 2, 0, w, std::min(H - u(80), top + (now.text ? u(60) : std::max(1, n) * rh) + u(70))}; Rect q = p; q.y = (H - p.h) / 2;
    c.round(q, float(u(12)), rgb(PANEL)); c.outline(q, float(u(12)), rgb(0x6A3029)); hit(q, nullptr); para(c, q.x + u(20), q.y + u(16), w - u(40), now.title, TEXT, 18, 2); const Rect body{q.x + u(14), q.y + top, w - u(28), q.h - top - u(60)};
    if (now.text) { input(c, {body.x + u(6), body.y, body.w - u(12), u(42)}, 3, entry, now.hint.c_str()); button(c, {q.x + q.w - u(170), q.y + q.h - u(50), u(150), u(36)}, local ? t("Accept", "Aceptar") : t("Give the order", "Dar la orden"), true, [this] { return write(); }); }
    else if (!n) c.textMid({body.x, body.y, body.w, u(40)}, t("Nobody and nothing fits right now.", "Ahora mismo no hay nada adecuado."), u(14), rgb(DIM));
    else rows(c, body, 90, n, rh, [&](int i, Rect r) { const Option& o = now.options[size_t(i)]; card(c, r, false); const bool two = !o.more.empty(); c.text(r.x + u(14), r.y + (two ? u(5) : u(13)), c.ellipsis(o.text, u(14), r.w - u(28), true), u(14), rgb(TEXT), true); if (two) c.text(r.x + u(14), r.y + u(25), c.ellipsis(o.more, u(12), r.w - u(28)), u(12), rgb(DIM)); const J v = o.value; hit(r, [this, v] { return answer(v); }); });
    small(c, {q.x + u(20), q.y + q.h - u(48), u(120), u(32)}, t("Cancel", "Cancelar"), false, [this] { cancel(); return Action::None; });
  }

  // ── command ──
  void choose(int a, bool add) { if (!add) { armies_ = {a}; units_.clear(); } else { if (!armies_.erase(a)) armies_.insert(a); units_.clear(); } }
  void look(const J& a) { for (const Army& q : world->armies) if (q.id == id(a)) focus(q.x, q.y, 2); }
  int target() const { // the place under the pointer, or else the one whose land it is
    if (hover.site >= 0) return hover.site;
    if (hover.army >= 0) return world->armies[size_t(hover.army)].site;
    int b = -1; float best = 1e9f; for (size_t i = 0; i < world->sites.size(); i++) { const float d = std::hypot(sx(world->sites[i].x) - mx, sy(world->sites[i].y) - my); if (d < best) { best = d; b = int(i); } } return b; }
  const Faction* neutral(int to) const { const Site* p = world->site(to); const int me = num(part("nation"), "id"); const Faction* f = p && p->owner >= 0 && p->owner != me && !world->atWar(p->owner, me) ? world->faction(p->owner) : nullptr; return f && std::find(f->allies.begin(), f->allies.end(), me) == f->allies.end() ? f : nullptr; }
  void clicked() override {
    if (tab != COMMAND) return MapUi::clicked();
    if (hover.army >= 0) { const int a = world->armies[size_t(hover.army)].id; if (army(a)) return choose(a, adding); }
    if (!adding) { armies_.clear(); units_.clear(); }
  }
  std::string tip() const override {
    if (tab != COMMAND || armies_.empty()) return {};
    const int to = target(), me = num(part("nation"), "id"); const Site* p = world->site(to); if (!p) return {};
    if (neutral(to)) return can("declare_war") ? t("At peace. Right click: declare war", "En paz. Clic derecho: declarar la guerra") : t("You are at peace with them", "Estáis en paz");
    return p->owner >= 0 && p->owner != me && world->atWar(p->owner, me) ? t("Right click: attack", "Clic derecho: atacar") : t("Right click: march here", "Clic derecho: marchar aquí");
  }
  void marks(Canvas& c) override { // under the troops: which armies are chosen, and where the order would take them
    const int to = over(mapR) && !armies_.empty() ? target() : -1, me = num(part("nation"), "id"); const Site* p = world->site(to); const bool attack = p && p->owner >= 0 && world->atWar(p->owner, me); if (p) c.ring(sx(p->x), sy(p->y), 19 * s, 2.4f * s, rgb(attack ? RED : GREEN));
    for (size_t i = 0; i < world->armies.size(); i++) if (armies_.count(world->armies[i].id) && army(world->armies[i].id)) { const auto [x, y] = armyAt(int(i)); c.round({int(x - 18 * s), int(y - 13 * s), u(37), u(27)}, 6 * s, rgb(GREEN, 0.95f)); if (p && p->name.size()) c.line(x, y, sx(p->x), sy(p->y), 1.8f * s, rgb(attack ? RED : GREEN, 0.7f), 7 * s); }
  }
  std::string titleOf(const J& a) const { const std::string n = str(a, "name"); return (n.empty() ? words().of(UNIT, str(a, "type")) : n) + (is(a, "detached") && n.empty() ? t(" (detached)", " (destacado)") : ""); }
  std::string doing(const J& a) const {
    const std::string m = str(a, "mission"), at = place(detail::integer(a, "site", -1)); const int to = detail::integer(a, "target", -1); if (m == "idle" || to < 0) return t("at ", "en ") + at;
    return t.mission(m) + " · " + at + (to != detail::integer(a, "site", -1) ? " → " + place(to) : "");
  }
  void panel(Canvas& c, Rect b) override {
    c.fill(b, rgb(PANEL)); c.fill({b.x, b.y, 1, b.h}, rgb(LINE)); panes.clear(); if (absent(c, b)) return;
    const int x = b.x + u(16), w = b.w - u(32); int y = b.y + u(12); const J& n = part("nation"); const auto& all = list(realm.data, "armies"); const J& you = part("you");
    c.text(x, y, c.ellipsis(words().style(str(you, "style")) + " " + str(you, "name"), u(17), w, true), u(17), rgb(TEXT), true); y += u(26);
    int field_ = 0; for (const J& a : all) field_ += !is(a, "detached"); c.text(x, y, t("Armies ", "Ejércitos ") + std::to_string(field_) + " / " + std::to_string(num(n, "maxArmies")), u(13), rgb(DIM)); const int bw = u(92);
    if (can("raise_army")) small(c, {x + w - bw, y - u(6), bw, u(28)}, t("Raise one", "Reunir uno"), false, [this] { return raise(); });
    if (all.size() > 1) small(c, {x + w - 2 * bw - u(6), y - u(6), bw, u(28)}, t("Choose all", "Elegir todos"), false, [this] { armies_.clear(); units_.clear(); for (const J& a : list(realm.data, "armies")) if (is(a, "yours")) armies_.insert(id(a)); return Action::None; });
    y += u(30); const int lh = u(54), shown = std::min<int>(4, std::max<int>(1, int(all.size())));
    if (all.empty()) para(c, x, y + u(4), w, t("You have no army in the field. Raise one from a garrison.", "No tienes ningún ejército en campaña. Reúne uno de una guarnición."));
    rows(c, {x - u(6), y, w + u(12), shown * lh}, 1, int(all.size()), lh, [&](int i, Rect r) {
      const J& a = all[size_t(i)]; const int k = id(a); card(c, r, armies_.count(k) > 0); c.text(r.x + u(10), r.y + u(5), std::to_string(i + 1), u(11), rgb(DIM)); const std::string g = str(detail::at(a, "general"), "name");
      const int e = c.text(r.x + u(26), r.y + u(4), c.ellipsis(titleOf(a), u(14), r.w / 2, true), u(14), rgb(TEXT), true); c.text(e + u(8), r.y + u(5), t.number(num(a, "troops")), u(13), rgb(GOLD), true); c.textRight(r.x + r.w - u(10), r.y + u(6), c.ellipsis(g.empty() ? t("no general", "sin general") : g, u(12), r.x + r.w - e - u(74)), u(12), rgb(is(a, "yours") ? TEXT : DIM));
      const std::string m = str(a, "mission"); c.text(r.x + u(26), r.y + u(26), c.ellipsis(doing(a), u(12), r.w - u(40)), u(12), rgb(m == "siege" || m == "attack" ? RED : DIM)); const J copy = a; hit(r, [this, k, copy] { choose(k, adding); if (!adding) look(copy); return Action::None; });
    });
    y += shown * lh + u(8); c.fill({b.x, y, b.w, 1}, rgb(LINE)); y += u(12); const int bottom = b.y + b.h - u(44); status(c, {x, bottom, w, u(36)});
    if (armies_.empty()) { para(c, x, y, w, t("Click one of your armies on the map or in the list. Then right-click a place to march there, or to attack it if you are at war.", "Haz clic en uno de tus ejércitos, en el mapa o en la lista. Después haz clic derecho en un lugar para marchar allí, o para atacarlo si estás en guerra."), DIM, 14, 6); return; }
    if (armies_.size() > 1) { group(c, x, y, w); return; }
    if (const J* a = army(*armies_.begin())) one(c, *a, x, y, w, bottom);
  }
  Action raise() {
    const bool self = is(part("nation"), "inPerson"); const int me = num(part("you"), "member"), cap = num(part("nation"), "capital"); const double guard = detail::num(part("empire"), "guard");
    auto general = [this, self, cap, guard](const J& d) {
      Question q{t("Who leads it?", "¿Quién lo manda?"), "general", {{t("The best one available", "El mejor disponible"), "", nullptr}}, false}; std::set<int> taken; for (const J& a : list(realm.data, "armies")) taken.insert(id(detail::at(a, "general")));
      for (const J& p : list(realm.data, "people")) { const std::string r = str(p, "rank"); const bool ruler = r == "ruler"; if (is(p, "child") || is(p, "jailed") || is(p, "away") || taken.count(id(p)) || r == "recruit" || r == "member" || (ruler && !self)) continue; q.options.push_back({str(p, "name"), ruler ? t("In person", "En persona") + std::string(num(d, "from") == cap && guard >= 2 ? t(", with the capital army", ", con el ejército de la capital") : "") : line(p), id(p)}); }
      return q;
    };
    return start({{"type", "raise_army"}, {"on", me >= 0}}, {where("from", t("Where do you raise the army?", "¿Dónde reúnes el ejército?"), [](const J& p) { return num(p, "garrison") >= 7; }, [this](const J& p) { return t("garrison ", "guarnición ") + t.number(num(p, "garrison")); }),
      count("amount", t("How many soldiers? They cost 2 cats each.", "¿Cuántos soldados? Cuestan 2 cats cada uno."), {5, 10, 15, 25, 35, 50, 75, 100, 150, 200, 300, 500, 1000}, [this](const J& d) { const J* p = find("places", num(d, "from")); return p ? int(num(*p, "garrison") * 0.8) : 0; }), general});
  }
  void group(Canvas& c, int x, int y, int w) { // several armies
    int troops = 0, yours = 0, site = -2; std::vector<J> back; for (int k : armies_) if (const J* a = army(k)) { troops += num(*a, "troops"); yours += is(*a, "yours"); const int at = detail::integer(*a, "site", -1); site = site == -2 || site == at ? at : -1; if (is(*a, "yours")) back.push_back({{"type", "retreat_army"}, {"army", k}}); }
    c.text(x, y, std::to_string(armies_.size()) + t(" armies · ", " ejércitos · ") + t.number(troops) + t(" troops", " soldados"), u(16), rgb(TEXT), true); y = para(c, x, y + u(28), w, t("Right-click a place and all of them march there.", "Haz clic derecho en un lugar y todos marcharán allí.")) + u(8); if (!yours) return;
    std::vector<Do> l{{t("All retreat", "Todos en retirada"), [this, back] { return send(back); }}};
    if (site >= 0 && armies_.size() <= 8) l.push_back({t("Join into one", "Unir en uno"), [this] { std::vector<J> o; const int first = *armies_.begin(); for (int k : armies_) if (k != first) o.push_back({{"type", "join_armies"}, {"army", first}, {"with", k}}); return send(o); }});
    y += buttons(c, {x, y, w, 0}, l, 2) + u(10); head(c, x, y, t("ALL UNITS OF THESE ARMIES", "TODAS LAS UNIDADES DE ESTOS EJÉRCITOS")); orderBar(c, x, y + u(20), w);
  }
  void orderBar(Canvas& c, int x, int y, int w) { // the chosen units, or the whole army when none is chosen
    std::vector<Do> l; const Term* tell = nullptr; const int g = u(6), h = u(32), cw = (w - 3 * g) / 4;
    for (size_t i = 0; i < UNIT_ORDER.size(); i++) {
      const Term& o = UNIT_ORDER[i]; const std::string k = o.key; const Rect r{x + int(i % 4) * (cw + g), y + int(i / 4) * (h + g), cw, h}; int same = 0, total = 0; for (int q : armies_) if (const J* a = army(q)) for (const J& v : list(*a, "units")) if (units_.empty() || units_.count(id(v))) { total++; same += str(v, "order") == k; }
      if (small(c, r, t.es ? o.es : o.en, total && same == total, [this, k] { std::vector<J> out; for (int q : armies_) { if (units_.empty()) out.push_back({{"type", "unit_order"}, {"army", q}, {"order", k}}); else for (int v : units_) out.push_back({{"type", "unit_order"}, {"army", q}, {"unit", v}, {"order", k}}); } return send(out); })) tell = &o;
    }
    c.text(x, y + 2 * (h + g) + u(2), c.ellipsis(tell ? (t.es ? tell->moreEs : tell->moreEn) : "", u(12), w), u(12), rgb(DIM));
  }
  void one(Canvas& c, const J& a, int x, int y, int w, int bottom) {
    const int k = id(a); const bool mine = is(a, "yours"); c.text(x, y, c.ellipsis(titleOf(a) + " · " + t.number(num(a, "troops")), u(16), w, true), u(16), rgb(TEXT), true); y += u(24); const J& g = detail::at(a, "general"); std::string lead = g.is_object() ? words().style(str(g, "title")) + " " + str(g, "name") : t("Nobody leads it", "Nadie lo manda"); if (num(a, "elite") > 0) lead += t(" · capital army ", " · ejército de la capital ") + std::to_string(num(a, "elite"));
    c.text(x, y, c.ellipsis(lead, u(12), w), u(12), rgb(GOLD)); y += u(20); if (const J& in = detail::at(a, "coming"); in.is_object()) { c.text(x, y, c.ellipsis(str(in, "name") + t(" arrives in ", " llega en ") + std::to_string(num(in, "days")) + t(" days", " días"), u(12), w), u(12), rgb(BLUE)); y += u(20); }
    for (int i = 0; i < 2; i++) { const int v = num(a, i ? "supply" : "morale"), top = i ? 20 : 100, q = x + i * (w / 2 + u(4)); c.text(q, y, i ? t("Food ", "Comida ") + std::to_string(v) + t(" days", " días") : t("Morale ", "Moral ") + std::to_string(v), u(12), rgb(DIM)); bar(c, {q, y + u(19), w / 2 - u(10), u(6)}, float(v) / top, rgb(mood(v * 100 / top))); } y += u(36);
    if (mine) {
      std::vector<Do> l{{t("Retreat", "Retirada"), [this, k] { return give({{"type", "retreat_army"}, {"army", k}}); }}, {t("Disband", "Disolver"), [this, k] { return start({{"type", "disband_army"}, {"army", k}}, {among("", t("Disband this army? At home the soldiers go back to the garrison; abroad they are lost.", "¿Disolver este ejército? En casa los soldados vuelven a la guarnición; fuera se pierden."), {{t("Yes, disband it", "Sí, disolverlo"), "", nullptr}})}); }}};
      if (can("send_commander")) l.push_back({t("Commander", "Comandante"), [this, k] { return start({{"type", "send_commander"}, {"army", k}}, {who("member", t("Who goes to take command?", "¿Quién va a tomar el mando?"), [](const J& p) { return str(p, "office") == "field_commander" || str(p, "office") == "cavalry_general"; })}); }});
      y += buttons(c, {x, y, w, 0}, l, 3) + u(6);
    }
    const bool join = !mine && can("serve_unit"); const auto& us = list(a, "units"); const int foot = mine ? u(206) : join ? u(70) : 0, rh = u(50); head(c, x, y, t("UNITS", "UNIDADES") + std::string(" · ") + std::to_string(us.size())); if (!units_.empty()) small(c, {x + w - u(90), y - u(5), u(90), u(22)}, t("None", "Ninguna"), false, [this] { units_.clear(); return Action::None; }); y += u(22);
    rows(c, {x - u(6), y, w + u(12), std::max(rh, bottom - foot - y)}, 2, int(us.size()), rh, [&](int i, Rect r) {
      const J& v = us[size_t(i)]; const int q = id(v); const std::string type = str(v, "type"), name = str(v, "name"); const J& ld = detail::at(v, "leader"); card(c, r, units_.count(q) > 0); const bool number = name.find_first_not_of("0123456789") == std::string::npos; const std::string full = (number ? words().of(UNIT, type) + " " + name : name) + (is(v, "special") ? " ★" : "");
      const int e = c.text(r.x + u(12), r.y + u(4), c.ellipsis(full, u(13), r.w / 2, true), u(13), rgb(is(v, "special") ? GOLD : TEXT), true); c.text(e + u(8), r.y + u(4), std::to_string(num(v, "troops")), u(13), rgb(GOLD), true); const std::string o = str(v, "order"); c.textRight(r.x + r.w - u(10), r.y + u(5), words().of(UNIT_ORDER, o), u(12), rgb(o == "assault" || o == "flank" ? RED : o == "line" ? DIM : GREEN), true);
      c.text(r.x + u(12), r.y + u(23), c.ellipsis((number ? "" : words().of(UNIT, type) + " · ") + words().style(str(ld, "title")) + " " + str(ld, "name") + men(v), u(11), r.w - u(24)), u(11), rgb(DIM)); if (join) hit(r, [this, q] { const bool was = units_.count(q) > 0; units_.clear(); if (!was) units_.insert(q); return Action::None; }); if (mine) hit(r, [this, q] { if (!units_.erase(q)) units_.insert(q); return Action::None; });
    });
    if (join) { // a soldier picks where to serve
      const J& p = detail::at(part("you"), "post"); const bool here = str(p, "as") == "soldier" && num(p, "army") == k; y = bottom - foot + u(8); std::vector<Do> l;
      if (str(p, "as") != "leader" && str(p, "as") != "general") l.push_back({units_.empty() ? t("Join this army", "Alistarme en este ejército") : t("Join this unit", "Alistarme en esta unidad"), [this, k] { J o{{"type", "serve_unit"}, {"army", k}}; if (!units_.empty()) o["unit"] = *units_.begin(); return give(o); }});
      if (here) l.push_back({t("Leave my unit", "Dejar mi unidad"), [this] { return give({{"type", "serve_unit"}, {"on", false}}); }});
      buttons(c, {x, y, w, 0}, l, l.size() > 1 ? 2 : 1);
    }
    if (!mine) return;
    y = bottom - foot + u(8); head(c, x, y, units_.empty() ? t("ORDER FOR THE WHOLE ARMY", "ORDEN PARA TODO EL EJÉRCITO") : t("ORDER FOR THE CHOSEN UNITS", "ORDEN PARA LAS UNIDADES ELEGIDAS")); y += u(18); orderBar(c, x, y, w); y += u(96);
    if (units_.size() == 1) {
      const int q = *units_.begin(); const J* v = nullptr; for (const J& z : us) if (id(z) == q) v = &z; if (!v) return;
      const J base{{"army", k}, {"unit", q}}; auto with = [base](const char* type) { J o = base; o["type"] = type; return o; }; const int n = num(*v, "troops"); const bool sp = is(*v, "special"); std::vector<Do> l;
      l.push_back({t("Name", "Nombre"), [this, with] { return start(with("name_unit"), {text("name", t("What is this unit called?", "¿Cómo se llama esta unidad?"))}); }});
      l.push_back({t("Leader", "Jefe"), [this, with] { return start(with("lead_unit"), {who("member", t("Who leads this unit?", "¿Quién manda esta unidad?"), serves)}); }});
      l.push_back({t("Add a member", "Añadir a alguien"), [this, with] { return start(with("serve_unit"), {who("member", t("Who serves in this unit?", "¿Quién sirve en esta unidad?"), serves)}); }});
      l.push_back({t("Detach", "Destacar"), [this, with] { return give(with("detach_unit")); }});
      l.push_back({t("Split", "Dividir"), [this, with, n] { return start(with("split_unit"), {count("amount", t("How many go into the new unit?", "¿Cuántos pasan a la nueva unidad?"), {2, 3, 4, 5, 8, 10, 15, 25, 35, 50, 75, 100, 150}, [n](const J&) { return n - 2; })}); }});
      l.push_back({sp ? t("Regulars", "Regulares") : t("Special forces", "Especiales"), [this, with, sp] { J o = with("special_unit"); o["on"] = !sp; return give(o); }}); buttons(c, {x, y, w, 0}, l, 3);
    } else if (units_.size() == 2) buttons(c, {x, y, w, 0}, {{t("Join the two units", "Unir las dos unidades"), [this, k] { return give({{"type", "merge_units"}, {"army", k}, {"unit", *units_.begin()}, {"with", *std::next(units_.begin())}}); }}}, 1);
    else if (units_.empty()) para(c, x, y, w, t("Choose one unit to name it, split it, send it off alone or give it a leader.", "Elige una unidad para ponerle nombre, dividirla, enviarla sola o darle un jefe."), DIM, 12, 2);
  }

  static std::string men(const J& unit) { std::string o; for (const J& m : list(unit, "men")) o += " · " + str(m, "name"); return o; } // the members who serve in it

  // ── government ──
  void government(Canvas& c, Rect b) override {
    panes.clear(); if (absent(c, b)) return;
    const bool empire = part("empire").is_object(); const J& n = part("nation"); const J& e = part("empire"); int x = b.x + u(20), y = b.y + u(14); const int w = b.w - u(40);
    c.text(x, y, c.ellipsis(str(n, "name"), u(22), w / 2, true), u(22), rgb(TEXT), true); c.text(x, y + u(32), c.ellipsis(empire ? t("Dynasty ", "Dinastía ") + str(e, "dynasty") + " · " + leader() : leader(), u(13), w / 2), u(13), rgb(GOLD));
    const std::pair<std::string, std::string> k[] = {{t("treasury", "tesoro"), t.compact(detail::num(n, "treasury"))}, {t("unity", "unidad"), std::to_string(num(n, "cohesion"))}, {t("justice", "justicia"), std::to_string(num(n, "justice"))}, {t("places", "lugares"), std::to_string(num(n, "places"))}}; int r = x + w; for (int i = 3; i >= 0; i--) { c.textRight(r, y, k[i].second, u(20), rgb(i == 1 || i == 2 ? mood(std::stoi(k[i].second)) : i ? TEXT : GOLD), true); c.textRight(r, y + u(27), k[i].first, u(11), rgb(DIM)); r -= u(104); }
    y += u(60); const char* names[] = {t("Court", "Corte"), t("Edicts", "Edictos"), t("Treasury", "Tesoro"), t("Colonies", "Colonias"), t("Other nations", "Otras naciones")}; for (int i = 0; i < 5; i++) { if (!empire && i > 0 && i < 4) continue; const Rect q{x, y, c.textWidth(names[i], u(13), true) + u(28), u(30)}; small(c, q, names[i], sub == i, [this, i] { sub = i; note.clear(); return Action::None; }); x += q.w + u(6); }
    if (can("proclaim_empire")) button(c, {b.x + b.w - u(240), y - u(3), u(220), u(36)}, t("Proclaim the empire", "Proclamar el imperio"), true, [this] { return give({{"type", "proclaim_empire"}}); }); else if (!empire && str(part("you"), "rank") == "ruler") c.textRight(b.x + b.w - u(20), y + u(6), t("With ", "Con ") + std::to_string(num(n, "proclaimAt")) + t(" places you can proclaim an empire.", " lugares puedes proclamar un imperio."), u(13), rgb(DIM));
    y += u(44); const Rect body{b.x + u(20), y, w, b.y + b.h - y - u(48)}; status(c, {body.x, b.y + b.h - u(42), w, u(36)}); if (!empire && sub > 0 && sub < 4) sub = 0;
    if (sub == 0) court(c, body, empire); else if (sub == 1) edicts(c, body); else if (sub == 2) money(c, body); else if (sub == 3) colonies(c, body); else abroad(c, body);
  }
  std::string leader() const { const std::string l = str(part("nation"), "leader"); const size_t p = l.find(' '); for (const char* two : {"High Warlord ", "High King ", "Lord Factor ", "Grand Factor "}) if (l.compare(0, std::strlen(two), two) == 0) return t.title(l.substr(0, std::strlen(two) - 1)) + l.substr(std::strlen(two) - 1); return p == std::string::npos ? l : t.title(l.substr(0, p)) + l.substr(p); }
  Rect box(Canvas& c, Rect r, const std::string& title) { c.round(r, float(u(10)), rgb(PANEL)); c.outline(r, float(u(10)), rgb(LINE)); head(c, r.x + u(14), r.y + u(12), title); return {r.x + u(10), r.y + u(34), r.w - u(20), r.h - u(44)}; }

  void court(Canvas& c, Rect b, bool empire) {
    const int g = u(14), side = std::min(u(360), b.w / 3), left = empire ? std::min(u(460), (b.w - side - 2 * g) / 2) : 0, mid = b.w - side - left - (empire ? 2 : 1) * g; const auto& all = list(realm.data, "people");
    if (empire) {
      const Rect r = box(c, {b.x, b.y, left, b.h}, t("OFFICES OF STATE", "CARGOS DEL ESTADO")); const auto& off = list(part("empire"), "offices");
      rows(c, r, 10, int(off.size()), u(66), [&](int i, Rect q) {
        const J& o = off[size_t(i)]; const std::string k = str(o, "id"); const J& h = detail::at(o, "holder"); const int hold = h.is_object() ? id(h) : -1; card(c, q, hold >= 0 && hold == person); const int bw = can("appoint_office") ? u(82) : 0;
        c.text(q.x + u(12), q.y + u(5), c.ellipsis(words().of(OFFICE, k), u(13), q.w - bw - u(30), true), u(13), rgb(TEXT), true); c.text(q.x + u(12), q.y + u(23), c.ellipsis(hold >= 0 ? str(h, "name") : t("Vacant", "Vacante"), u(12), q.w - bw - u(30)), u(12), rgb(hold >= 0 ? GOLD : RED)); c.text(q.x + u(12), q.y + u(40), c.ellipsis(words().more(OFFICE, k), u(11), q.w - bw - u(30)), u(11), rgb(DIM)); if (hold >= 0) hit(q, [this, hold] { person = hold; return Action::None; });
        if (bw) small(c, {q.x + q.w - bw - u(8), q.y + u(15), bw, u(28)}, hold >= 0 ? t("Replace", "Cambiar") : t("Appoint", "Nombrar"), false, [this, k, hold] { return start({{"type", "appoint_office"}, {"office", k}}, {who("member", words().of(OFFICE, k), [hold](const J& p) { return serves(p) && id(p) != hold; })}); });
      });
    }
    const Rect r = box(c, {b.x + (empire ? left + g : 0), b.y, mid, b.h}, t("PEOPLE OF THE REALM", "GENTE DEL REINO") + std::string(" · ") + std::to_string(all.size()) + " / " + std::to_string(num(part("nation"), "memberCap")));
    rows(c, r, 11, int(all.size()), u(48), [&](int i, Rect q) {
      const J& p = all[size_t(i)]; const int k = id(p); card(c, q, k == person); const int rw = u(130); c.text(q.x + u(12), q.y + u(4), c.ellipsis(str(p, "name") + (is(p, "player") ? t(" (player)", " (jugador)") : ""), u(14), q.w - rw - u(20), true), u(14), rgb(is(p, "jailed") ? DIM : TEXT), true);
      std::string sub_ = words().style(str(p, "style")); if (has(p, "house") && has(p, "office")) sub_ += " · " + words().of(OFFICE, str(p, "office")); if (has(p, "age") && has(p, "house")) sub_ += " · " + std::to_string(num(p, "age")) + t(" years", " años"); if (is(p, "captive")) sub_ = t("Held by another nation", "En manos de otra nación"); else if (is(p, "jailed")) sub_ += t(" · in jail", " · en la cárcel"); else if (is(p, "away")) sub_ += t(" · on a mission", " · en una misión");
      c.text(q.x + u(12), q.y + u(23), c.ellipsis(sub_, u(12), q.w - rw - u(20)), u(12), rgb(is(p, "captive") ? RED : has(p, "house") ? GOLD : DIM)); const int l = num(p, "loyalty"); c.textRight(q.x + q.w - u(12), q.y + u(5), t("loyalty ", "lealtad ") + std::to_string(l), u(12), rgb(mood(l)), true); c.textRight(q.x + q.w - u(12), q.y + u(23), t("skill ", "habilidad ") + std::to_string(num(p, "skill")), u(12), rgb(DIM)); hit(q, [this, k] { person = k; return Action::None; });
    });
    one(c, {b.x + b.w - side, b.y, side, b.h}, empire);
  }
  void one(Canvas& c, Rect b, bool empire) { // the chosen person, and what can be done with them
    const J* q = find("people", person); const Rect r = box(c, b, q ? t("THIS PERSON", "ESTA PERSONA") : t("SECRETS", "SECRETOS")); int y = r.y; const int x = r.x + u(4), w = r.w - u(8);
    if (!q) { y = para(c, x, y, w, t("Click somebody to see what you can do.", "Haz clic en alguien para ver qué puedes hacer.")) + u(10); plot(c, x, y, w); return; }
    const J& p = *q; const int k = id(p); y = para(c, x, y, w, str(p, "name"), TEXT, 18, 2); y = para(c, x, y, w, words().style(str(p, "style")), GOLD, 13, 2) + u(8); fact(c, x, w, y, t("Loyalty", "Lealtad"), std::to_string(num(p, "loyalty")), mood(num(p, "loyalty"))); fact(c, x, w, y, t("Skill", "Habilidad"), std::to_string(num(p, "skill"))); if (has(p, "age")) fact(c, x, w, y, t("Age", "Edad"), std::to_string(num(p, "age"))); fact(c, x, w, y, t("Lives in", "Vive en"), place(detail::integer(p, "site", -1)));
    if (has(p, "fief")) { fact(c, x, w, y, t("Estate", "Finca"), place(num(p, "fief")), GOLD); fact(c, x, w, y, t("Own troops", "Tropas propias"), std::to_string(num(p, "guard"))); }
    if (has(p, "warden")) fact(c, x, w, y, t("Warden of", "Vigila"), place(num(p, "warden")));
    if (const J& o = detail::at(p, "colony"); o.is_object()) fact(c, x, w, y, str(o, "role") == "governor" ? t("Tax governor of", "Gobernador fiscal de") : t("Tax magistrate of", "Magistrado fiscal de"), place(detail::integer(o, "site", -1)));
    y += u(10); std::vector<Do> l; const std::string house = str(p, "house"); const bool ruler = str(p, "rank") == "ruler", free = !is(p, "jailed") && !is(p, "child") && !is(p, "away") && !ruler && house != "empress"; const J m{{"member", k}}; auto with = [m](const char* type) { J o = m; o["type"] = type; return o; };
    auto add = [&](const char* type, const std::string& text, std::function<Action()> f) { if (can(type)) l.push_back({text, std::move(f)}); };
    if (is(p, "captive")) add("ransom", t("Pay the ransom", "Pagar el rescate"), [this, with] { return give(with("ransom")); });
    if (free && empire) {
      add("appoint_office", t("Give an office", "Dar un cargo"), [this, with] { std::vector<Option> o; for (const Term& z : OFFICE) o.push_back({t.es ? z.es : z.en, t.es ? z.moreEs : z.moreEn, z.key}); return start(with("appoint_office"), {among("office", t("Which office?", "¿Qué cargo?"), o)}); }); if (has(p, "office")) add("dismiss_office", t("Dismiss", "Destituir"), [this, with] { return give(with("dismiss_office")); });
      if (!has(p, "fief")) add("enfeoff", house.empty() ? t("Make a duke", "Hacer duque") : t("Grant an estate", "Dar una finca"), [this, with] { std::set<int> used; for (const J& z : list(realm.data, "people")) if (has(z, "fief")) used.insert(num(z, "fief")); return start(with("enfeoff"), {where("site", t("Which place becomes the estate?", "¿Qué lugar será su finca?"), [used](const J& z) { return !is(z, "capital") && !used.count(id(z)); }, [this](const J& z) { return t("population ", "población ") + t.number(num(z, "pop")); })}); });
      else { add("call_banners", t("Call up the troops", "Llamar a sus tropas"), [this, with] { return give(with("call_banners")); }); add("revoke_fief", t("Take the estate", "Quitar la finca"), [this, with] { return give(with("revoke_fief")); }); }
      if (!has(p, "fief")) add("assign_warden", t("Warden of an estate", "Vigilar una finca"), [this, with] { std::vector<Option> o; for (const J& z : list(realm.data, "people")) if (has(z, "fief")) o.push_back({place(num(z, "fief")), words().style(str(z, "style")) + " " + str(z, "name"), num(z, "fief")}); return start(with("assign_warden"), {among("site", t("Which princedom shall they watch?", "¿Qué principado debe vigilar?"), o)}); });
      add("send_envoy", t("Send as envoy", "Enviar de embajador"), [this, with] { std::vector<Option> o; for (const char* z : {"peace", "alliance", "trade", "vassalage"}) o.push_back({words().of(MISC, z), "", z}); return start(with("send_envoy"), {land("faction", t("To which nation?", "¿A qué nación?")), among("proposal", t("What do they ask for?", "¿Qué pide?"), o)}); });
    }
    if (empire && !ruler && !is(p, "jailed")) { if (house == "prince" || house == "kin") add("name_heir", t("Name as heir", "Nombrar heredero"), [this, with] { return give(with("name_heir")); }); if (house.empty()) add("adopt", t("Adopt into the house", "Adoptar en la casa"), [this, with] { return give(with("adopt")); }); }
    y += buttons(c, {x, y, w, 0}, l, 2) + u(6); small(c, {x, std::min(y, b.y + b.h - u(40)), u(90), u(28)}, t("Close", "Cerrar"), false, [this] { person = -1; return Action::None; });
  }
  void plot(Canvas& c, int x, int y, int w) { // a rebellion in secret, for anybody but the ruler
    const J& p = part("plot"); if (p.is_object()) {
      c.text(x, y, t("Your conspiracy", "Tu conspiración"), u(15), rgb(RED), true); y += u(26); fact(c, x, w, y, t("Support", "Apoyo"), std::to_string(num(p, "support")) + " %", num(p, "support") >= 50 ? GREEN : GOLD); fact(c, x, w, y, t("Number for friends", "Número para amigos"), std::to_string(num(p, "id"))); if (is(p, "backed")) fact(c, x, w, y, t("Foreign gold", "Oro extranjero"), t("yes", "sí")); std::string n; for (const J& z : list(p, "people")) if (z.is_string() && n.size() < 200) n += (n.empty() ? "" : ", ") + z.get<std::string>(); y = para(c, x, y, w, n) + u(8);
      std::vector<Do> l{{t("Gather support", "Buscar apoyos"), [this] { return give({{"type", "fund_plot"}}); }}, {t("Leave it", "Abandonarla"), [this] { return give({{"type", "leave_plot"}}); }}}; if (is(p, "leads")) l.insert(l.begin(), {t("Rise up!", "¡Alzarse!"), [this] { return give({{"type", "rise"}}); }}); buttons(c, {x, y, w, 0}, l, 2); return;
    }
    if (!can("conspire")) return;
    c.text(x, y, t("A secret rebellion", "Una rebelión secreta"), u(15), rgb(RED), true); y = para(c, x, y + u(26), w, t("Gather people in secret and break away with part of the land. The Censorate may find out.", "Reúne gente en secreto y sepárate con parte de la tierra. El Censorado puede descubrirlo."), DIM, 13, 5) + u(8);
    buttons(c, {x, y, w, 0}, {{t("Begin one", "Empezar una"), [this] { return give({{"type", "conspire"}}); }}, {t("Join a friend's", "Unirse a otra"), [this] { return start({{"type", "join_plot"}}, {text("id", t("The number your friend gave you", "El número que te dio tu amigo"))}); }}}, 2);
  }

  void edicts(Canvas& c, Rect b) {
    const int g = u(14), left = (b.w - g) / 2; const J& e = part("empire"); const bool ok = can("issue_edict"); Rect r = box(c, {b.x, b.y, left, b.h}, t("DECREE", "DECRETAR"));
    rows(c, r, 20, int(EDICT.size()), u(62), [&](int i, Rect q) {
      const Term& o = EDICT[size_t(i)]; const std::string k = o.key; card(c, q, false); const int cost = num(detail::at(e, "prices"), o.key), bw = ok ? u(92) : 0; c.text(q.x + u(12), q.y + u(7), t.es ? o.es : o.en, u(14), rgb(TEXT), true); if (cost) c.textRight(q.x + q.w - bw - u(18), q.y + u(8), cats(cost), u(12), rgb(GOLD)); c.text(q.x + u(12), q.y + u(30), c.ellipsis(t.es ? o.moreEs : o.moreEn, u(12), q.w - bw - u(30)), u(12), rgb(DIM)); if (!ok) return;
      small(c, {q.x + q.w - bw - u(8), q.y + u(13), bw, u(30)}, t("Decree", "Decretar"), false, [this, k] {
        std::vector<Ask> l; if (k == "proclamation") l.push_back(text("text", t("Your words to the realm", "Tus palabras al reino"))); if (k == "condemn") l.push_back(land("target", t("Whom do you condemn?", "¿A quién condenas?")));
        if (k == "heavy_tax" || k == "war_levy" || k == "austerity") l.push_back(among("force", t("The Chancellery may send a harsh edict back.", "La Cancillería puede devolver un edicto duro."), {{t("Let them review it", "Que lo revisen"), "", false}, {t("Insist", "Insistir"), t("It passes, but unity suffers.", "Se aprueba, pero la unidad sufre."), true}}));
        return start({{"type", "issue_edict"}, {"edict", k}}, l);
      });
    });
    const auto& done = list(e, "edicts"); r = box(c, {b.x + left + g, b.y, b.w - left - g, b.h}, t("EDICTS OF THIS REIGN", "EDICTOS DE ESTE REINADO") + std::string(" · ") + t("heard in ", "conocidos en el ") + std::to_string(num(e, "reach")) + t("% of the land", " % del territorio"));
    if (done.empty()) para(c, r.x + u(6), r.y, r.w, t("None yet.", "Ninguno todavía."));
    rows(c, r, 21, int(done.size()), u(62), [&](int i, Rect q) {
      const J& x = done[size_t(i)]; const std::string st = str(x, "stage"), k = str(x, "type"); const int n = id(x), bw = can("send_edict") && is(x, "sendable") ? u(120) : 0; card(c, q, false); c.text(q.x + u(12), q.y + u(7), c.ellipsis(k == "proclamation" ? "«" + str(x, "text") + "»" : words().of(EDICT, k), u(14), q.w - bw - u(30), true), u(14), rgb(TEXT), true);
      c.text(q.x + u(12), q.y + u(30), c.ellipsis(words().of(MISC, st) + " · " + str(x, "by"), u(12), q.w - bw - u(30)), u(12), rgb(st == "in force" ? GREEN : st == "sent back" ? RED : DIM)); if (bw) small(c, {q.x + q.w - bw - u(8), q.y + u(13), bw, u(30)}, t("Send abroad", "Enviar fuera"), false, [this, n] { return start({{"type", "send_edict"}, {"id", n}}, {land("faction", t("To which nation does the messenger go?", "¿A qué nación va el mensajero?"))}); });
    });
  }

  void money(Canvas& c, Rect b) {
    const int g = u(14), cw = (b.w - 2 * g) / 3; const J& e = part("empire"); const J& n = part("nation"); Rect r = box(c, {b.x, b.y, cw, b.h}, t("BUDGET", "PRESUPUESTO")); int x = r.x + u(4), w = r.w - u(8), y = r.y; const bool ok = can("set_budget");
    fact(c, x, w, y, t("Treasury", "Tesoro"), cats(detail::num(n, "treasury")), GOLD); fact(c, x, w, y, t("Income a day", "Ingresos al día"), cats(num(e, "revenue"))); fact(c, x, w, y, t("Grain of the state", "Grano del Estado"), t.number(num(e, "grain"))); fact(c, x, w, y, t("Capital army", "Ejército de la capital"), t.number(num(e, "guard"))); y = para(c, x, y + u(4), w, t("Every ten days, this share of the spare money goes to each fund:", "Cada diez días, esta parte del dinero sobrante va a cada fondo:"), DIM, 12, 3) + u(6);
    for (const char* k : {"war", "cities", "politics"}) {
      const int v = num(detail::at(e, "budget"), k); c.text(x, y, words().of(MISC, k), u(14), rgb(TEXT), true); c.textRight(x + w, y, cats(detail::num(detail::at(e, "funds"), k)), u(13), rgb(GOLD), true); y += u(24); bar(c, {x, y + u(11), w - u(120), u(8)}, v / 100.f, rgb(k[0] == 'w' ? RED : k[0] == 'c' ? BLUE : 0xA98BDB)); c.textRight(x + w - u(70), y + u(5), std::to_string(v) + " %", u(13), rgb(TEXT)); const std::string f = k;
      if (ok) for (int i = 0; i < 2; i++) small(c, {x + w - u(60) + i * u(32), y + u(1), u(28), u(26)}, i ? "+" : "−", false, [this, f, v, i] { return give({{"type", "set_budget"}, {f, std::clamp(v + (i ? 5 : -5), 0, 100)}}); });
      y += u(40);
    }
    r = box(c, {b.x + cw + g, b.y, cw, b.h}, t("LAST 30 DAYS", "ÚLTIMOS 30 DÍAS")); x = r.x + u(4); w = r.w - u(8); y = r.y; double sum = 0; const J& led = detail::at(e, "ledger"); if (led.is_object()) for (auto& [k, v] : led.items()) { if (!v.is_number() || y > r.y + r.h / 2) continue; const double q = v.get<double>(); sum += q; fact(c, x, w, y, words().of(MISC, k), (q > 0 ? "+" : "") + t.number(q), q < 0 ? 0xFF8D84 : GREEN); } c.fill({x, y, w, 1}, rgb(LINE)); y += u(6); fact(c, x, w, y, t("Balance", "Saldo"), (sum > 0 ? "+" : "") + t.number(sum), sum < 0 ? RED : GREEN);
    y += u(14); head(c, x, y, t("OFFICIALS", "FUNCIONARIOS")); y += u(22); const int pay = num(e, "pay"); c.text(x, y + u(4), t("Pay", "Sueldo") + std::string(" ") + std::to_string(pay) + " %", u(14), rgb(TEXT), true); if (can("set_pay")) for (int i = 0; i < 2; i++) small(c, {x + w - u(60) + i * u(32), y, u(28), u(26)}, i ? "+" : "−", false, [this, pay, i] { return give({{"type", "set_pay"}, {"amount", std::clamp(pay + (i ? 10 : -10), 0, 300)}}); }); y = para(c, x, y + u(32), w, t("Badly paid officials are easy to bribe.", "A un funcionario mal pagado es fácil sobornarlo."), DIM, 12, 2) + u(6);
    const std::string now_ = str(e, "method"); int q = 0; for (const char* k : {"recommendation", "examination", "patronage"}) { const std::string m = k; small(c, {x + q * (w + u(6)) / 3, y, (w + u(6)) / 3 - u(6), u(30)}, words().of(MISC, k), now_ == k, [this, m] { return can("set_recruitment") ? give({{"type", "set_recruitment"}, {"method", m}}) : Action::None; }); q++; } y += u(38);
    std::vector<Do> l; if (can("recruit_official")) l.push_back({t("Recruit one", "Reclutar uno"), [this] { return give({{"type", "recruit_official"}}); }}); if (can("delegate")) { const bool on_ = is(e, "delegate"); l.push_back({on_ ? t("I appoint them myself", "Nombrarlos yo") : t("Fill vacancies for me", "Que se nombren solos"), [this, on_] { return give({{"type", "delegate"}, {"on", !on_}}); }}); } buttons(c, {x, y, w, 0}, l, 2);
    r = box(c, {b.x + 2 * (cw + g), b.y, b.w - 2 * (cw + g), b.h}, t("MOVEMENTS AND CITIES", "MOVIMIENTOS Y CIUDADES")); x = r.x + u(4); w = r.w - u(8); y = r.y; const std::pair<const char*, const char*> mv[] = {{"loyalist", t("unity rises", "sube la unidad")}, {"reform", t("justice rises", "sube la justicia")}, {"war_party", t("more recruits", "más reclutas")}};
    for (auto [k, what] : mv) { const std::string m = k; c.text(x, y, words().of(MISC, k), u(14), rgb(TEXT), true); c.text(x, y + u(19), what, u(11), rgb(DIM)); bar(c, {x + w / 2, y + u(12), w / 2 - u(100), u(7)}, num(detail::at(e, "movements"), k) / 200.f, rgb(0xA98BDB)); if (can("sponsor_movement")) small(c, {x + w - u(88), y + u(2), u(88), u(28)}, t("Sponsor", "Financiar"), false, [this, m] { return start({{"type", "sponsor_movement"}, {"movement", m}}, {gold(words().of(MISC, m))}); }); y += u(44); }
    y += u(8); head(c, x, y, t("EXPAND A PLACE", "AMPLIAR UN LUGAR")); y += u(22); const auto& pl = list(realm.data, "places"); rows(c, {r.x, y, r.w, r.y + r.h - y}, 30, int(pl.size()), u(40), [&](int i, Rect z) { const J& p = pl[size_t(i)]; const int k = id(p), done = num(p, "expanded"); card(c, z, false); const int bw = can("expand_city") && done < 4 ? u(120) : 0; c.text(z.x + u(12), z.y + u(8), c.ellipsis(str(p, "name"), u(13), z.w - bw - u(90), true), u(13), rgb(is(p, "capital") ? GOLD : TEXT), true); c.textRight(z.x + z.w - bw - u(14), z.y + u(9), std::to_string(done) + " / 4", u(12), rgb(DIM)); if (bw) small(c, {z.x + z.w - bw - u(6), z.y + u(4), bw, u(26)}, cats(num(p, "expandCost")), false, [this, k] { return give({{"type", "expand_city"}, {"site", k}}); }); });
  }

  Action found(bool military) {
    std::set<int> used; for (const J& z : list(realm.data, "colonies")) used.insert(num(z, "site")); for (const J& z : list(realm.data, "people")) if (has(z, "fief")) used.insert(num(z, "fief"));
    return start({{"type", "found_colony"}, {"kind", military ? "military" : "farm"}}, {where("site", military ? t("Where do the troops get land? Only where you conquered it lately.", "¿Dónde reciben tierra los soldados? Solo donde conquistaste hace poco.") : t("Where do the peasants settle? Inland, away from other nations.", "¿Dónde se asientan los campesinos? En el interior, lejos de otras naciones."), [used, military](const J& p) { return !is(p, "capital") && !used.count(id(p)) && (military ? is(p, "taken") && num(p, "garrison") >= 8 : num(p, "pop") >= 15); }, [this](const J& p) { return t("garrison ", "guarnición ") + t.number(num(p, "garrison")) + t(" · population ", " · población ") + t.number(num(p, "pop")); }),
      count("amount", t("How many settlers?", "¿Cuántos colonos?"), {6, 10, 15, 20, 30, 50, 80, 120, 200}, [this, military](const J& d) { const J* p = find("places", num(d, "site")); return p ? int(num(*p, military ? "garrison" : "pop") * (military ? 0.8 : 0.4)) : 0; })});
  }
  void colonies(Canvas& c, Rect b) {
    const auto& all = list(realm.data, "colonies"); const Rect r = box(c, b, t("AGRICULTURAL COLONIES", "COLONIAS AGRÍCOLAS") + std::string(" · ") + std::to_string(all.size()) + " / " + std::to_string(std::max(1, num(part("nation"), "places") / 4)));
    if (can("found_colony")) { small(c, {b.x + b.w - u(210), b.y + u(6), u(198), u(26)}, t("Settle peasants", "Asentar campesinos"), false, [this] { return found(false); }); small(c, {b.x + b.w - u(414), b.y + u(6), u(198), u(26)}, t("Give land to troops", "Dar tierra a soldados"), false, [this] { return found(true); }); }
    if (all.empty()) para(c, r.x + u(8), r.y + u(6), r.w - u(16), t("None yet. Troops farm and hold the land you conquered; peasants farm inland with livestock of the state. The state takes 60% of each harvest.", "Ninguna todavía. Los soldados cultivan y defienden la tierra conquistada; los campesinos cultivan en el interior con ganado del Estado. El Estado se queda el 60 % de cada cosecha."), DIM, 14, 4);
    rows(c, r, 40, int(all.size()), u(128), [&](int i, Rect q) {
      const J& o = all[size_t(i)]; const int at = num(o, "site"); const bool mil = str(o, "kind") == "military"; card(c, q, false); c.round({q.x, q.y + u(10), u(4), q.h - u(20)}, float(u(2)), rgb(mil ? RED : GREEN)); const int x = q.x + u(18), e = c.text(x, q.y + u(8), str(o, "name"), u(16), rgb(TEXT), true); c.text(e + u(12), q.y + u(11), mil ? t("military colony", "colonia militar") : t("farming colony", "colonia agrícola"), u(12), rgb(mil ? 0xFF8D84 : GREEN));
      if (mil) c.textRight(q.x + q.w - u(14), q.y + u(10), is(o, "feedsItself") ? t("feeds itself", "se abastece sola") : t("supplied by the capital", "la abastece la capital"), u(12), rgb(is(o, "feedsItself") ? GREEN : GOLD), true);
      const std::pair<std::string, int> f[] = {{t("men", "hombres"), num(o, "men")}, {t("women", "mujeres"), num(o, "women")}, {t("children", "niños"), num(o, "children")}, {t("houses", "casas"), num(o, "houses")}, {t("livestock", "ganado"), num(o, "livestock")}, {t("granary", "granero"), num(o, "granary")}, {mil ? t("weapons", "armas") : t("soldiers", "soldados"), num(o, mil ? "weapons" : "quartered")}, {t("last harvest", "última cosecha"), num(o, "harvest")}, {t("cats sent", "cats enviados"), num(o, "sent")}}; const int fw = (q.w - u(30)) / 9; for (int k = 0; k < 9; k++) { c.text(x + k * fw, q.y + u(36), t.compact(f[k].second), u(15), rgb(TEXT), true); c.text(x + k * fw, q.y + u(56), c.ellipsis(f[k].first, u(11), fw - u(4)), u(11), rgb(DIM)); }
      const std::string gov = str(o, "governor"), mag = str(o, "magistrate"); std::vector<Do> l; for (int k = 0; k < 2; k++) if (can("appoint_colony")) l.push_back({(k ? t("Tax magistrate: ", "Magistrado: ") : t("Tax governor: ", "Gobernador: ")) + ((k ? mag : gov).empty() ? std::string(t("vacant", "vacante")) : k ? mag : gov), [this, at, k] { return start({{"type", "appoint_colony"}, {"site", at}, {"role", k ? "magistrate" : "governor"}}, {who("member", k ? t("Who is the tax magistrate?", "¿Quién será el magistrado fiscal?") : t("Who is the tax governor?", "¿Quién será el gobernador fiscal?"), serves)}); }});
      if (can("set_remittance")) { const bool on_ = is(o, "remit"); l.push_back({on_ ? t("Sends its surplus", "Envía lo que sobra") : t("Keeps its surplus", "Guarda lo que sobra"), [this, at, on_] { return give({{"type", "set_remittance"}, {"site", at}, {"on", !on_}}); }}); }
      if (can("give_livestock")) l.push_back({t("Give livestock", "Dar ganado"), [this, at] { const int most_ = int(purse("cities") / 3); return start({{"type", "give_livestock"}, {"site", at}}, {count("amount", t("How many animals? 3 cats each.", "¿Cuántos animales? 3 cats cada uno."), {5, 10, 20, 50, 100}, [most_](const J&) { return most_; })}); }});
      if (!mil && can("quarter_troops")) l.push_back({t("Quarter troops", "Alojar tropas"), [this, at] { const J* p = find("places", at); int have = p ? num(*p, "garrison") : 0; for (const J& z : list(realm.data, "colonies")) if (num(z, "site") == at) have += num(z, "quartered"); return start({{"type", "quarter_troops"}, {"site", at}}, {count("amount", t("How many soldiers live in the village?", "¿Cuántos soldados se alojan en la aldea?"), {0, 5, 10, 20, 40, 80, 150}, [have](const J&) { return have; })}); }});
      if (!l.empty()) buttons(c, {x, q.y + u(82), q.w - u(32), 0}, l, int(l.size()));
    });
  }

  void abroad(Canvas& c, Rect b) {
    const int g = u(14), cw = (b.w - 2 * g) * 3 / 10, mid = (b.w - 2 * g) * 4 / 10; const auto& around = list(realm.data, "abroad"); const auto& asked = list(realm.data, "proposals"); const auto& bands = list(realm.data, "bands"); Rect a{b.x, b.y, cw, b.h};
    if (!asked.empty()) {
      const int h = std::min(u(170), u(48) + int(asked.size()) * u(62)); const Rect r = box(c, {b.x, b.y, cw, h}, t("ENVOYS WAITING", "ENVIADOS A LA ESPERA")); a.y += h + g; a.h -= h + g;
      rows(c, r, 50, int(asked.size()), u(62), [&](int i, Rect q) { const J& p = asked[size_t(i)]; const int k = id(p); card(c, q, false); c.text(q.x + u(10), q.y + u(4), c.ellipsis(str(p, "name") + ": " + words().of(MISC, str(p, "what")), u(13), q.w - u(20), true), u(13), rgb(GOLD), true); if (can("answer_proposal")) for (int z = 0; z < 2; z++) small(c, {q.x + u(10) + z * u(96), q.y + u(26), u(90), u(24)}, z ? t("Refuse", "Rechazar") : t("Accept", "Aceptar"), false, [this, k, z] { return give({{"type", "answer_proposal"}, {"id", k}, {"on", z == 0}}); }); });
    }
    if (!bands.empty()) {
      const int h = std::min(a.h / 3, u(48) + int(bands.size()) * u(48)); const Rect r = box(c, {b.x, a.y + a.h - h, cw, h}, t("BANDITS NEARBY", "BANDIDOS CERCA")); a.h -= h + g;
      rows(c, r, 51, int(bands.size()), u(48), [&](int i, Rect q) { const J& p = bands[size_t(i)]; const int k = id(p); card(c, q, false); c.text(q.x + u(10), q.y + u(4), c.ellipsis(std::to_string(num(p, "size")) + t(" at ", " en ") + place(num(p, "site")), u(13), q.w - u(170), true), u(13), rgb(TEXT), true); c.text(q.x + u(10), q.y + u(22), t("favour ", "favor ") + std::to_string(num(p, "favour")), u(11), rgb(DIM)); const int price = num(p, "price"); if (can("enlist")) small(c, {q.x + q.w - u(84), q.y + u(7), u(78), u(28)}, t("Enlist", "Alistar"), false, [this, k, price] { return start({{"type", "enlist"}, {"band", k}}, {means(price)}); }); if (can("gift")) small(c, {q.x + q.w - u(152), q.y + u(7), u(62), u(28)}, t("Gift", "Regalo"), false, [this, k] { return start({{"type", "gift"}, {"band", k}}, {gold(t("A gift worth how much?", "¿Un regalo de cuánto?"))}); }); });
    }
    const Rect r = box(c, a, t("NATIONS AROUND", "NACIONES VECINAS")); if (!find("abroad", nation) && !around.empty()) nation = id(around[0]);
    rows(c, r, 52, int(around.size()), u(50), [&](int i, Rect q) { const J& p = around[size_t(i)]; const int k = id(p); const Faction* f = world->faction(k); card(c, q, k == nation); c.round({q.x, q.y + u(8), u(4), q.h - u(16)}, float(u(2)), f ? f->colour : rgb(DIM)); c.text(q.x + u(14), q.y + u(5), c.ellipsis(str(p, "name"), u(14), q.w - u(24), true), u(14), rgb(TEXT), true); const bool war = is(p, "war"); c.text(q.x + u(14), q.y + u(24), (war ? t("at war", "en guerra") : is(p, "ally") ? t("ally", "aliado") : t("at peace", "en paz")) + std::string(" · ") + places(num(p, "places")) + (is(p, "empire") ? t(" · empire", " · imperio") : ""), u(12), rgb(war ? RED : is(p, "ally") ? BLUE : DIM)); hit(q, [this, k] { nation = k; return Action::None; }); });
    const J* q = find("abroad", nation); const Rect m{b.x + cw + g, b.y, mid, b.h}, e{m.x + mid + g, b.y, b.w - cw - mid - 2 * g, b.h}; if (!q) return;
    foreign(c, m, *q); const Rect z = box(c, e, t("SECRETS OF THIS COURT", "SECRETOS DE ESA CORTE")); if (!detail::at(*q, "people").is_array()) { para(c, z.x + u(4), z.y, z.w - u(8), t("Only the ruler, the counsellor-in-chief, the Censorate and the Chamberlain of Dependencies see this.", "Solo lo ven quien gobierna, el consejero jefe, el Censorado y el chambelán de Dependencias."), DIM, 13, 5); return; }
    secrets(c, z, *q);
  }
  Ask means(int price) const { return among("means", t("How do you win them over?", "¿Cómo te los ganas?"), {{t("With gold", "Con oro"), cats(price), "gold"}, {t("By force", "Por la fuerza"), t("You must be much stronger, and they will not love you.", "Debes ser mucho más fuerte, y no te querrán."), "force"}, {t("Good will", "Buena voluntad"), t("Needs 60 favour. Earn it with gifts.", "Hace falta 60 de favor. Se gana con regalos."), "goodwill"}}); }
  void foreign(Canvas& c, Rect b, const J& p) {
    const int k = id(p); const Rect r = box(c, b, t("DIPLOMACY", "DIPLOMACIA")); const int x = r.x + u(4), w = r.w - u(8); int y = para(c, x, r.y, w, str(p, "name"), TEXT, 18, 2); if (const Faction* f = world->faction(k)) { y = para(c, x, y, w, t.title(f->title) + " " + f->ruler, GOLD, 13, 1) + u(8); fact(c, x, w, y, t("Power", "Poder"), std::to_string(f->score)); fact(c, x, w, y, t("Troops", "Soldados"), t.number(f->troops)); }
    fact(c, x, w, y, t("Favour they hold for you", "Favor que te tienen"), std::to_string(num(p, "favour")), num(p, "favour") >= 60 ? GREEN : TEXT); if (has(p, "spies")) fact(c, x, w, y, t("Your spies there", "Tus espías allí"), std::to_string(num(p, "spies")) + " %"); y += u(8); std::vector<Do> l; const J n{{"faction", k}}; auto with = [n](const char* type) { J o = n; o["type"] = type; return o; };
    if (can("send_envoy")) for (const char* z : {"peace", "alliance", "trade", "vassalage"}) { if ((!std::strcmp(z, "peace")) != is(p, "war")) continue; const std::string what = z; l.push_back({t("Envoy: ", "Enviado: ") + words().of(MISC, z), [this, with, what] { J o = with("send_envoy"); o["proposal"] = what; return start(o, {who("member", t("Who goes as envoy?", "¿Quién va de enviado?"), serves)}); }}); }
    if (can("gift")) l.push_back({t("Send a gift", "Enviar un regalo"), [this, with] { return start(with("gift"), {gold(t("A gift worth how much?", "¿Un regalo de cuánto?"))}); }});
    if (can("enlist") && has(p, "tribePrice")) { const int price = num(p, "tribePrice"); l.push_back({t("Take into service", "Tomar a su servicio"), [this, with, price] { return start(with("enlist"), {means(price)}); }}); }
    if (can("send_spies")) l.push_back({t("Send spies", "Enviar espías") + std::string(" · 25 cats"), [this, with] { return give(with("send_spies")); }});
    if (can("agitate")) l.push_back({t("Pay agitators", "Pagar agitadores"), [this, with] { return start(with("agitate"), {gold(t("How much for the enemies of their government?", "¿Cuánto para los enemigos de su gobierno?"))}); }});
    if (can("declare_war") && !is(p, "war")) l.push_back({t("Declare war", "Declarar la guerra"), [this, with] { return start(with("declare_war"), {among("", t("Declare war on them?", "¿Declararles la guerra?"), {{t("Yes: war", "Sí: guerra"), "", nullptr}})}); }});
    y += buttons(c, {x, y, w, 0}, l, 2) + u(14);
    const auto& road = list(realm.data, "messengers"); if (!road.empty() && y < b.y + b.h - u(90)) { head(c, x, y, t("YOUR PEOPLE ON THE ROAD", "TU GENTE EN CAMINO")); y += u(20); rows(c, {r.x, y, r.w, r.y + r.h - y}, 53, int(road.size()), u(28), [&](int i, Rect q) { const J& z = road[size_t(i)]; c.text(q.x + u(6), q.y, c.ellipsis(words().of(MISC, str(z, "kind")) + " · " + place(num(z, "site")) + " → " + place(num(z, "to")), u(12), q.w - u(12)), u(12), rgb(DIM)); }); }
  }
  void secrets(Canvas& c, Rect r, const J& p) {
    const auto& who_ = list(p, "people"); const int k = id(p);
    rows(c, r, 54, int(who_.size()), u(78), [&](int i, Rect q) {
      const J& z = who_[size_t(i)]; const J base{{"faction", k}, {"member", id(z)}}; auto with = [base](const char* type) { J o = base; o["type"] = type; return o; }; const int hold = num(z, "hold"); const bool held = is(z, "captive"); card(c, q, hold >= 60); c.text(q.x + u(10), q.y + u(4), c.ellipsis(str(z, "name"), u(13), q.w - u(110), true), u(13), rgb(TEXT), true); c.text(q.x + u(10), q.y + u(21), c.ellipsis(words().style(str(z, "style")), u(11), q.w - u(20)), u(11), rgb(DIM));
      if (held || hold) c.textRight(q.x + q.w - u(10), q.y + u(5), held ? t("your captive", "tu cautivo") : hold >= 60 ? t("serves you", "te sirve") : t("yours ", "tuyo ") + std::to_string(hold) + " %", u(12), rgb(hold >= 60 || held ? GREEN : GOLD), true);
      if (is(z, "player")) { c.text(q.x + u(10), q.y + u(44), t("a player", "un jugador"), u(12), rgb(DIM)); return; }
      std::vector<Do> l; if (held) { if (can("release_captive")) { l.push_back({t("Let go", "Soltar"), [this, with] { J o = with("release_captive"); o["as"] = "free"; return give(o); }}); l.push_back({t("Send home as a puppet", "Devolver como títere"), [this, with] { J o = with("release_captive"); o["as"] = "puppet"; return give(o); }}); } }
      else { if (can("bribe")) l.push_back({t("Bribe", "Sobornar"), [this, with] { return start(with("bribe"), {gold(t("How much?", "¿Cuánto?"))}); }}); if (can("threaten")) l.push_back({t("Threaten", "Amenazar"), [this, with] { return give(with("threaten")); }}); if (can("abduct")) l.push_back({t("Abduct", "Secuestrar"), [this, with] { return give(with("abduct")); }}); } if (!l.empty()) buttons(c, {q.x + u(8), q.y + u(39), q.w - u(16), 0}, l, int(l.size()));
    });
  }
};

}  // namespace aow
