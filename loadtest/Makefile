# Linux build of the KenshiMP dedicated server + test client, without cmake.
# Third-party code is vendored at the commits the upstream project pins.
V        ?= default
AOW      ?= 0
BUILD    := build/$(V)
BINSUF   := $(if $(filter default,$(V)),,-$(V))
CXX      ?= g++
CC       ?= gcc
OPT      ?= -O2
COMMON   := src/KenshiMP.Common
AOWDEF   := $(if $(filter 1,$(AOW)),-DAOW_BRIDGE,)
AOWINC   := $(if $(filter 1,$(AOW)),-I../strategic-server/clients/cpp,)
INCLUDES := $(AOWINC) -I$(COMMON)/include -Ivendor/enet/include -Ivendor/spdlog/include -Ivendor/json/include
MAXP     ?= 128
FRAG     ?= 0
CHUNK    ?= 0
UP       ?= 2097152
UPDEF    := -DKMP_UPSTREAM_LIMIT_VALUE=$(UP)
INTEREST ?= 0
LOD      ?= 0
CHUNKDEF := $(if $(filter 1,$(CHUNK)),-DKMP_CHUNK_POSITIONS,) $(if $(filter 1,$(INTEREST)),-DKMP_INTEREST,) $(if $(filter 1,$(LOD)),-DKMP_INTEREST_LOD,)
FRAGDEF  := $(if $(filter 1,$(FRAG)),-DKMP_UNRELIABLE_FRAGMENTS,)
DEFS     := $(AOWDEF) $(FRAGDEF) $(CHUNKDEF) $(UPDEF) -DKMP_MAX_PLAYERS_VALUE=$(MAXP) -DSPDLOG_HEADER_ONLY -DHAS_FCNTL=1 -DHAS_POLL=1 -DHAS_GETNAMEINFO=1 -DHAS_GETADDRINFO=1 \
            -DHAS_GETHOSTBYNAME_R=1 -DHAS_GETHOSTBYADDR_R=1 -DHAS_INET_PTON=1 -DHAS_INET_NTOP=1 \
            -DHAS_MSGHDR_FLAGS=1 -DHAS_SOCKLEN_T=1
CXXFLAGS := -std=c++17 $(OPT) -pthread $(INCLUDES) $(DEFS) -Wno-attributes
CFLAGS   := $(OPT) -Ivendor/enet/include $(DEFS)

ENET_SRC   := callbacks compress host list packet peer protocol unix
ENET_OBJ   := $(addprefix build/enet/,$(addsuffix .o,$(ENET_SRC)))
COMMON_OBJ := $(patsubst $(COMMON)/src/%.cpp,$(BUILD)/common/%.o,$(wildcard $(COMMON)/src/*.cpp))
SERVER_SRC := $(filter-out src/KenshiMP.Server/upnp.cpp,$(wildcard src/KenshiMP.Server/*.cpp))
SERVER_OBJ := $(patsubst src/KenshiMP.Server/%.cpp,$(BUILD)/server/%.o,$(SERVER_SRC))

all: bin/kenshimp-server$(BINSUF) bin/kenshimp-testclient bin/kenshimp-swarm

bin/kenshimp-server$(BINSUF): $(SERVER_OBJ) $(COMMON_OBJ) $(ENET_OBJ)
	@mkdir -p bin; $(CXX) $(CXXFLAGS) -o $@ $^
bin/kenshimp-testclient: $(BUILD)/testclient/main.o $(COMMON_OBJ) $(ENET_OBJ)
	@mkdir -p bin; $(CXX) $(CXXFLAGS) -o $@ $^

bin/kenshimp-swarm: $(BUILD)/swarm/main.o $(COMMON_OBJ) $(ENET_OBJ)
	@mkdir -p bin; $(CXX) $(CXXFLAGS) -o $@ $^

$(BUILD)/swarm/main.o: src/swarm/main.cpp
	@mkdir -p $(@D); $(CXX) $(CXXFLAGS) -c $< -o $@

build/enet/%.o: vendor/enet/%.c
	@mkdir -p $(@D); $(CC) $(CFLAGS) -c $< -o $@
$(BUILD)/common/%.o: $(COMMON)/src/%.cpp
	@mkdir -p $(@D); $(CXX) $(CXXFLAGS) -c $< -o $@
$(BUILD)/server/%.o: src/KenshiMP.Server/%.cpp
	@mkdir -p $(@D); $(CXX) $(CXXFLAGS) -Isrc/KenshiMP.Server -c $< -o $@
$(BUILD)/testclient/main.o: src/KenshiMP.TestClient/main.cpp
	@mkdir -p $(@D); $(CXX) $(CXXFLAGS) -c $< -o $@

clean:
	rm -rf build bin
.PHONY: all clean
