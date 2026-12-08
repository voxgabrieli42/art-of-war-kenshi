// Every word the Battle Map shows, in English and Spanish (it follows the game's own language setting).
#pragma once
#include <map>
#include <string>
#include "model.hpp"

namespace aow {

struct Words {
  bool es = false;
  const char* operator()(const char* en, const char* esText) const { return es ? esText : en; }

  std::string number(double v) const { // 51783 -> 51,783 or 51.783
    std::string s = std::to_string((long long)std::llround(std::fabs(v))); for (int i = int(s.size()) - 3; i > 0; i -= 3) s.insert(size_t(i), es ? "." : ",");
    return v <= -0.5 ? "-" + s : s;
  }
  std::string compact(double v) const { // 51783 -> 51.8k
    const double a = std::fabs(v); if (a < 10000) return number(v);
    char b[32]; std::snprintf(b, sizeof b, "%.1f%s", v / (a >= 1e6 ? 1e6 : 1e3), a >= 1e6 ? "M" : "k"); std::string s = b;
    if (es) for (char& c : s) if (c == '.') c = ',';
    return s;
  }
  std::string percent(float v) const { char b[16]; std::snprintf(b, sizeof b, "%.1f", v); std::string s = b; if (es) for (char& c : s) if (c == '.') c = ','; return s + (es ? " %" : "%"); }
  std::string ago(int days) const { if (days <= 0) return (*this)("today", "hoy"); return es ? "hace " + std::to_string(days) + " d" : std::to_string(days) + "d ago"; }

  std::string look(const std::map<std::string, const char*>& t, const std::string& k) const { if (!es) return k; auto it = t.find(k); return it == t.end() ? k : it->second; }
  std::string season(const std::string& s) const { static const std::map<std::string, const char*> t{{"spring", "primavera"}, {"summer", "verano"}, {"autumn", "otoño"}, {"winter", "invierno"}}; return look(t, s); }
  std::string rank(const std::string& s) const { static const std::map<std::string, const char*> t{{"gang", "pandilla"}, {"band", "banda"}, {"kingdom", "reino"}, {"realm", "gran reino"}, {"empire", "imperio"}}; return look(t, s); }
  std::string region(const std::string& s) const {
    static const std::map<std::string, const char*> t{{"North-West", "Noroeste"}, {"Northlands", "Tierras del Norte"}, {"North-East", "Noreste"}, {"Western Marches", "Marcas del Oeste"}, {"Heartland", "Corazón"}, {"Eastern Marches", "Marcas del Este"}, {"South-West", "Suroeste"}, {"Southlands", "Tierras del Sur"}, {"South-East", "Sureste"}};
    return look(t, s);
  }
  std::string title(const std::string& s) const {
    static const std::map<std::string, const char*> t{{"Warchief", "Caudillo"}, {"Warlord", "Señor de la guerra"}, {"Warlord-King", "Rey guerrero"}, {"High Warlord", "Gran señor de la guerra"}, {"Warlord-Emperor", "Emperador guerrero"}, {"Foreman", "Capataz"}, {"Steward-General", "Senescal general"}, {"King", "Rey"}, {"High King", "Gran Rey"}, {"Emperor", "Emperador"}, {"Boss", "Jefe"}, {"Broker", "Mercader mayor"}, {"Lord Factor", "Señor del comercio"}, {"Grand Factor", "Gran señor del comercio"}, {"Autarch", "Autarca"}};
    return look(t, s);
  }
  std::string mission(const std::string& s) const { static const std::map<std::string, const char*> t{{"idle", "a la espera"}, {"siege", "asedio"}, {"march", "en marcha"}, {"attack", "al ataque"}, {"return", "de regreso"}, {"defend", "en defensa"}}; return look(t, s); }
  std::string tier(int t) const { static const char* en[] = {"camp", "outpost", "village", "town", "city"}; static const char* e[] = {"campamento", "puesto", "aldea", "pueblo", "ciudad"}; return es ? e[std::clamp(t, 0, 4)] : en[std::clamp(t, 0, 4)]; }

  // The server writes events in English. The common ones are rebuilt in Spanish from their data; the rest keep the original text.
  std::string event(const World& w, const Event& e) const {
    if (!es) return e.title;
    const Faction* a = e.factions.size() > 0 ? w.faction(e.factions[0]) : nullptr; const Faction* b = e.factions.size() > 1 ? w.faction(e.factions[1]) : nullptr; const Site* s = w.site(e.site);
    if (a && b && s) {
      if (e.type == "captured") return a->name + " arrebató " + s->name + " a " + b->name;
      if (e.type == "army_battle") return "Batalla en " + s->name + ": " + a->name + " contra " + b->name;
      if (e.type == "army_arrived") return a->name + " asedia " + s->name + ", de " + b->name;
    }
    if (a && b) {
      if (e.type == "war") return a->name + " declaró la guerra a " + b->name;
      if (e.type == "civil_war") return "Guerra civil: " + a->name + " contra " + b->name;
      if (e.type == "peace") return a->name + " y " + b->name + " firmaron la paz";
      if (e.type == "alliance") return a->name + " y " + b->name + " son ahora aliados";
      if (e.type == "alliance_broken") return a->name + " rompió su alianza con " + b->name;
      if (e.type == "route_cut") return "Se cortó la ruta comercial entre " + a->name + " y " + b->name;
      if (e.type == "bounty_placed") return a->name + " puso precio a la cabeza de " + (b->ruler.empty() ? b->name : b->ruler + ", de " + b->name);
    }
    if (a && s) {
      if (e.type == "army_raised") return a->name + " reunió un ejército en " + s->name;
      if (e.type == "army_routed") return "Derrota del ejército de " + a->name + " en " + s->name;
      if (e.type == "colony") return a->name + " fundó una colonia en " + s->name;
      if (e.type == "razed") return a->name + " arrasó " + s->name;
      if (e.type == "settlement") return s->name + ", de " + a->name + ", sigue creciendo";
    }
    return e.title;
  }
};

}  // namespace aow
