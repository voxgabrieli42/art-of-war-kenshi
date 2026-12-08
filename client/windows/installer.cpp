// Installs or removes the KenshiMP client and the Battle Map (F1) in Kenshi for Windows. The same steps as client/linux/install.sh, in one
// file: everything it copies is inside the .exe (build.sh puts it there). Double click asks; "install [folder]" and "uninstall [folder]" do not.
// -municode defines UNICODE
#include <windows.h>
#include <shlobj.h>
#include <bcrypt.h>
#include <tlhelp32.h>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <regex>
#include <string>
#include <vector>
#include "payload.h" // PAYLOAD: { resource id, L"path inside Kenshi" }, and EXE_SHA256

namespace fs = std::filesystem;
struct Fail { std::string text; };

static std::string utf8(const std::wstring& w) { std::string s(WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr), 0); WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), s.data(), (int)s.size(), nullptr, nullptr); return s; }
static std::wstring wide(const std::string& s) { std::wstring w(MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0), 0); MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), w.data(), (int)w.size()); return w; }
static void say(const std::string& s) { std::printf("%s\n", s.c_str()); std::fflush(stdout); }

static std::string readAll(const fs::path& p) { std::ifstream f(p, std::ios::binary); if (!f) throw Fail{"No se puede leer " + utf8(p.wstring())}; return {std::istreambuf_iterator<char>(f), {}}; }
static void writeAll(const fs::path& p, const char* data, size_t size) { // whole or not at all: a power cut never leaves half a file
    const fs::path t = p.wstring() + L".aow-new";
    { std::ofstream f(t, std::ios::binary); f.write(data, (std::streamsize)size); f.close(); if (!f) { DeleteFileW(t.c_str()); throw Fail{"Windows no deja escribir en la carpeta de Kenshi.\nCierra esta ventana, haz clic derecho en el instalador y elige \"Ejecutar como administrador\"."}; } }
    if (!MoveFileExW(t.c_str(), p.c_str(), MOVEFILE_REPLACE_EXISTING)) { DeleteFileW(t.c_str()); throw Fail{"No se pudo reemplazar " + utf8(p.filename().wstring()) + ". ¿Está Kenshi abierto?"}; }
}

// The .cfg files are kept byte by byte: only the line itself comes or goes, with the line ending the file already uses.
static bool hasLine(const std::string& t, const std::string& line, size_t& from, size_t& to) {
    for (size_t a = 0; a < t.size();) {
        size_t nl = t.find('\n', a), end = nl == std::string::npos ? t.size() : nl; to = nl == std::string::npos ? t.size() : nl + 1;
        if (end > a && t[end - 1] == '\r') end--;
        if (t.compare(a, end - a, line) == 0) { from = a; return true; }
        a = to;
    }
    return false;
}
static void addLine(const fs::path& p, const std::string& line) {
    std::string t = fs::exists(p) ? readAll(p) : ""; size_t a, b; if (hasLine(t, line, a, b)) return;
    const std::string eol = t.find('\n') != std::string::npos && t.find("\r\n") == std::string::npos ? "\n" : "\r\n";
    if (!t.empty() && t.back() != '\n') t += eol;
    t += line + eol; writeAll(p, t.data(), t.size());
}
static void removeLine(const fs::path& p, const std::string& line) {
    if (!fs::exists(p)) return;
    std::string t = readAll(p); size_t a, b; if (!hasLine(t, line, a, b)) return;
    t.erase(a, b - a); writeAll(p, t.data(), t.size());
}

static std::wstring registry(HKEY root, const wchar_t* key, const wchar_t* value) {
    wchar_t v[1024]; DWORD n = sizeof(v); return RegGetValueW(root, key, value, RRF_RT_REG_SZ | RRF_SUBKEY_WOW6432KEY, nullptr, v, &n) == ERROR_SUCCESS ? v : L"";
}
static bool isKenshi(const fs::path& p) { std::error_code e; return fs::is_regular_file(p / L"kenshi_x64.exe", e); }
static fs::path findKenshi() { // in any Steam library, also on another disk
    std::vector<fs::path> in;
    for (const std::wstring& s : {registry(HKEY_CURRENT_USER, L"Software\\Valve\\Steam", L"SteamPath"), registry(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Valve\\Steam", L"InstallPath")}) {
        if (s.empty()) continue;
        in.push_back(s); const fs::path list = fs::path(s) / L"steamapps" / L"libraryfolders.vdf"; std::error_code e; if (!fs::is_regular_file(list, e)) continue;
        const std::string t = readAll(list); const std::regex path("\"path\"\\s+\"([^\"]+)\"");
        for (std::sregex_iterator i(t.begin(), t.end(), path), end; i != end; ++i) in.push_back(wide(std::regex_replace((*i)[1].str(), std::regex("\\\\\\\\"), "\\")));
    }
    for (auto& p : in) { const fs::path k = p / L"steamapps" / L"common" / L"Kenshi"; if (isKenshi(k)) return fs::path(k).make_preferred(); }
    return {};
}
static bool running() {
    HANDLE h = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0); PROCESSENTRY32W e{}; e.dwSize = sizeof(e); bool yes = false;
    for (BOOL ok = Process32FirstW(h, &e); ok; ok = Process32NextW(h, &e)) if (_wcsicmp(e.szExeFile, L"kenshi_x64.exe") == 0) yes = true;
    CloseHandle(h); return yes;
}
static std::string sha256(const std::string& d) {
    BCRYPT_ALG_HANDLE a = nullptr; unsigned char h[32] = {}; char x[65] = {};
    if (BCryptOpenAlgorithmProvider(&a, BCRYPT_SHA256_ALGORITHM, nullptr, 0) != 0) return "";
    BCryptHash(a, nullptr, 0, (PUCHAR)d.data(), (ULONG)d.size(), h, 32); BCryptCloseAlgorithmProvider(a, 0);
    for (int i = 0; i < 32; i++) std::snprintf(x + 2 * i, 3, "%02x", h[i]);
    return x;
}

// KenshiMP starts as "Player" on 127.0.0.1 unless this file says otherwise. Later the plugin keeps it up to date (battlemap/src/plugin.cpp, remember).
static void firstSettings() {
    wchar_t app[MAX_PATH]; const std::string server = SERVER; const size_t c = server.rfind(':'); if (c == std::string::npos || FAILED(SHGetFolderPathW(nullptr, CSIDL_APPDATA, nullptr, 0, app))) return;
    const fs::path dir = fs::path(app) / L"KenshiMP", file = dir / L"client.json"; std::error_code e; fs::create_directories(dir, e); if (fs::exists(file, e)) return;
    std::string name; fs::file_time_type best{}; // the name used before, if any
    for (const auto& f : fs::directory_iterator(dir, e)) {
        const std::wstring n = f.path().filename().wstring(); if (n.rfind(L"client_", 0) != 0 || f.path().extension() != L".json") continue;
        const std::string t = readAll(f.path()); std::smatch m; const auto at = f.last_write_time(e);
        if (std::regex_search(t, m, std::regex("\"playerName\": *\"([A-Za-z0-9 ._-]+)\"")) && m[1] != "Player" && (name.empty() || at > best)) { name = m[1]; best = at; }
    }
    if (name.empty()) name = "Player-" + std::to_string(1000 + GetTickCount64() / 16 % 9000);
    const std::string j = "{ \"playerName\": \"" + name + "\", \"lastServer\": \"" + server.substr(0, c) + "\", \"lastPort\": " + server.substr(c + 1) + ", \"favoriteServers\": [\"" + server + "\"], \"masterServer\": \"\" }\r\n";
    writeAll(file, j.data(), j.size()); say("\nServidor: " + server + "\nTu nombre allí: " + name + " (puedes cambiarlo en JOIN GAME)");
}

static void install(const fs::path& k) {
    const fs::path backup = k / L"KenshiMP_backup"; std::error_code e; fs::create_directories(backup, e);
    for (const wchar_t* f : {L"Plugins_x64.cfg", L"data\\mods.cfg", L"data\\gui\\layout\\Kenshi_MainMenu.layout"}) {
        const fs::path b = backup / (fs::path(f).filename().wstring() + L".bak");
        if (fs::exists(k / f) && !fs::exists(b)) { const std::string t = readAll(k / f); writeAll(b, t.data(), t.size()); }
    }
    for (auto& p : PAYLOAD) {
        HRSRC r = FindResourceW(nullptr, MAKEINTRESOURCEW(p.id), RT_RCDATA); if (!r) throw Fail{"El instalador está dañado. Vuelve a descargarlo."};
        const fs::path to = k / p.path; fs::create_directories(to.parent_path(), e);
        writeAll(to, (const char*)LockResource(LoadResource(nullptr, r)), SizeofResource(nullptr, r));
    }
    fs::remove(k / L"data" / L"kenshi-online.mod", e); // it belongs in mods\ only: in both, Kenshi loads it twice
    addLine(k / L"Plugins_x64.cfg", "Plugin=KenshiMP.Core"); addLine(k / L"Plugins_x64.cfg", "Plugin=KenshiAoW");
    addLine(k / L"data" / L"mods.cfg", "kenshi-online.mod"); addLine(k / L"data" / L"__mods.list", "kenshi-online");
    say("\nInstalado en: " + utf8(k.wstring()) + "\nCopia de los originales: " + utf8(backup.wstring()));
    if (sha256(readAll(k / L"kenshi_x64.exe")) != EXE_SHA256) say("\nAviso: este Kenshi no es el 1.0.68 de Steam con el que se probó el mod. Puede que haya que abrir la partida a mano.");
    firstSettings();
    say("\nPara jugar: en el menú principal de Kenshi, pulsa ART OF WAR. Después, JOIN GAME y CONNECT, o elige el servidor en SERVER BROWSER.\nCada jugador necesita un nombre distinto.");
}
static void uninstall(const fs::path& k) {
    removeLine(k / L"Plugins_x64.cfg", "Plugin=KenshiMP.Core"); removeLine(k / L"Plugins_x64.cfg", "Plugin=KenshiAoW");
    removeLine(k / L"data" / L"mods.cfg", "kenshi-online.mod"); removeLine(k / L"data" / L"__mods.list", "kenshi-online");
    const fs::path menu = k / L"data" / L"gui" / L"layout" / L"Kenshi_MainMenu.layout", old = k / L"KenshiMP_backup" / L"Kenshi_MainMenu.layout.bak"; std::error_code e;
    for (auto& p : PAYLOAD) if (k / p.path != menu) fs::remove(k / p.path, e);
    fs::remove(k / L"KenshiAoW.log", e); fs::remove(k / L"mods" / L"kenshi-online", e); fs::remove(k / L"KenshiAoW_licenses", e); // folders: only if empty
    if (fs::exists(old)) { const std::string t = readAll(old); writeAll(menu, t.data(), t.size()); }
    say("\nQuitado de: " + utf8(k.wstring()) + "\nLos originales siguen en KenshiMP_backup. Tus partidas no se han tocado.");
}

int wmain(int argc, wchar_t** argv) {
    SetConsoleOutputCP(CP_UTF8); SetConsoleTitleW(L"Art Of War");
    const bool ask = argc < 2; int code = 0; std::wstring action = ask ? L"" : argv[1];
    auto line = [] { std::wstring s; wchar_t b[1024]; DWORD n = 0; if (ReadConsoleW(GetStdHandle(STD_INPUT_HANDLE), b, 1023, &n, nullptr)) s.assign(b, n); while (!s.empty() && wcschr(L"\r\n \"", s.back())) s.pop_back(); while (!s.empty() && wcschr(L" \"", s[0])) s.erase(0, 1); return s; };
    try {
        if (!ask && action != L"install" && action != L"uninstall") throw Fail{"Uso: instalador [install|uninstall] [carpeta de Kenshi]"};
        fs::path k = argc > 2 ? fs::path(argv[2]) : findKenshi();
        if (k.empty() && ask) { say("No encuentro Kenshi. En Steam: clic derecho en Kenshi > Administrar > Ver archivos locales.\nCopia la ruta de esa carpeta, pégala aquí y pulsa Enter:"); k = line(); }
        if (k.empty() || !isKenshi(k)) throw Fail{"No encuentro kenshi_x64.exe en la carpeta de Kenshi."};
        if (!fs::exists(k / L"Plugins_x64.cfg")) throw Fail{"Falta Plugins_x64.cfg: esta copia de Kenshi no parece completa."};
        if (ask) { say("Art Of War\n\nKenshi está en: " + utf8(k.wstring()) + "\n\nPulsa Enter para instalar o actualizar, o escribe Q y Enter para quitar el mod:"); const std::wstring a = line(); action = a == L"q" || a == L"Q" ? L"uninstall" : L"install"; }
        if (running()) throw Fail{"Kenshi está abierto. Ciérralo y vuelve a intentarlo."};
        if (action == L"install") install(k); else uninstall(k);
    } catch (const Fail& f) { say("\n" + f.text); code = 1; } catch (const std::exception& x) { say(std::string("\nError: ") + x.what()); code = 1; }
    if (ask) { say("\nPulsa Enter para cerrar."); line(); }
    return code;
}
