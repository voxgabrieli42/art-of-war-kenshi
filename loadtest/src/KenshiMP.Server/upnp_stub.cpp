// Linux build: UPnP port mapping is a Windows COM feature and is irrelevant for a load-test server.
#include "upnp.h"
namespace kmp {
bool UPnPMapper::AddMapping(uint16_t, uint16_t, const std::string&, const std::string&) { return false; }
bool UPnPMapper::RemoveMapping(uint16_t, const std::string&) { return false; }
std::string UPnPMapper::GetExternalIP() { return ""; }
std::string UPnPMapper::GetLocalIP() { return "127.0.0.1"; }
} // namespace kmp
