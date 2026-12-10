# The in-game Battle Map plugin. Cross-compiles to Windows from Linux; `make preview` draws it without the game.
# Needs: g++-mingw-w64-x86-64-posix libstb-dev nlohmann-json3-dev fonts-dejavu-core   (tests also: wine64 xvfb)
WIN   = x86_64-w64-mingw32-g++-posix
FONTS = /usr/share/fonts/truetype/dejavu
INC   = -Ibuild -Ibuild/inc -isystem /usr/include/stb
HDRS  = $(wildcard src/*.hpp) build/fonts.hpp build/inc/nlohmann
WARN  = -Wall -Wextra -Wno-missing-field-initializers -Wno-cast-function-type

all: build/KenshiAoW.dll
build/fonts.hpp: ; @mkdir -p build
	{ echo '#pragma once'; for f in regular:DejaVuSans bold:DejaVuSans-Bold; do echo "static const unsigned char font_$${f%%:*}[] = {"; xxd -i < $(FONTS)/$${f#*:}.ttf; echo '};'; done; } > $@
build/inc/nlohmann: ; @mkdir -p build/inc && ln -sfn /usr/include/nlohmann $@
build/KenshiAoW.dll: src/plugin.cpp $(HDRS)
	$(WIN) -std=c++17 -O2 $(WARN) $(INC) -shared -static -s -o $@ src/plugin.cpp -ld3d11 -ldxgi -ldinput8 -ldxguid -lws2_32 -lshell32 -lbcrypt -luuid
build/preview: src/preview.cpp $(HDRS)
	g++ -std=c++17 -O2 -g $(WARN) $(INC) $(SAN) -o $@ src/preview.cpp
build/host.exe: test/host.cpp build/inc/nlohmann
	$(WIN) -std=c++17 -O1 $(WARN) $(INC) -static -o $@ test/host.cpp -ld3d11 -ldxgi -ldinput8 -ldxguid -luuid -lgdi32
build/discord.exe: test/discord.cpp ; @mkdir -p build
	$(WIN) -std=c++17 -O1 $(WARN) -static -o $@ test/discord.cpp
build/locate: test/locate.cpp src/locate.hpp ; @mkdir -p build
	g++ -std=c++17 -O2 $(WARN) -o $@ test/locate.cpp
build/save: test/save.cpp src/save.hpp src/handover.hpp build/inc/nlohmann
	g++ -std=c++17 -O1 -g -fsanitize=address,undefined $(WARN) $(INC) -o $@ test/save.cpp
preview: build/preview
clean: ; rm -rf build
.PHONY: all preview clean
