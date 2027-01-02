APP_NAME := San
APP_VERSION := $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
BIN := bin/san-app
LOCAL_SAN := bin/san
SAN_BIN := $(if $(wildcard $(LOCAL_SAN)),$(LOCAL_SAN),$(shell which san 2>/dev/null))

.PHONY: frontend build run web test bundle-mac dmg-mac install-mac clean

frontend:
	cd frontend && npm run build

build: frontend
	@mkdir -p bin
	go build -tags production -ldflags="-s -w -X main.AppVersion=$(APP_VERSION)" -o $(BIN) .

run: build
	./$(BIN)

web: build
	./$(BIN) --web

test:
	go test -v ./internal/...

bundle-mac: build
	@rm -rf dist/$(APP_NAME).app
	@mkdir -p dist/$(APP_NAME).app/Contents/MacOS dist/$(APP_NAME).app/Contents/Resources/bin
	@cp $(BIN) dist/$(APP_NAME).app/Contents/MacOS/san-app
	@if [ -f build/San.icns ]; then \
		cp build/San.icns dist/$(APP_NAME).app/Contents/Resources/San.icns; \
	fi
	@if [ -n "$(SAN_BIN)" ] && [ -x "$(SAN_BIN)" ]; then \
		cp "$(SAN_BIN)" dist/$(APP_NAME).app/Contents/Resources/bin/san; \
		chmod +x dist/$(APP_NAME).app/Contents/Resources/bin/san; \
		echo "Bundled san binary from $(SAN_BIN)"; \
	else \
		echo "Note: local san not found; app will auto-download san on first launch"; \
	fi
	@cp build/Info.plist dist/$(APP_NAME).app/Contents/Info.plist
	@ver="$$(echo "$(APP_VERSION)" | sed -E 's/^v//; s/[^0-9.].*//')"; \
	if [ -n "$$ver" ]; then \
		plutil -replace CFBundleShortVersionString -string "$$ver" dist/$(APP_NAME).app/Contents/Info.plist; \
		plutil -replace CFBundleVersion -string "$$ver" dist/$(APP_NAME).app/Contents/Info.plist; \
	fi
	@if command -v codesign >/dev/null 2>&1; then \
		codesign --deep --force --entitlements build/entitlements.plist --sign - dist/$(APP_NAME).app; \
	fi
	@echo "Built dist/$(APP_NAME).app"

dmg-mac: bundle-mac
	@rm -rf dist/dmg-stage dist/$(APP_NAME).dmg
	@mkdir -p dist/dmg-stage
	@cp -R dist/$(APP_NAME).app dist/dmg-stage/
	@ln -s /Applications dist/dmg-stage/Applications
	@hdiutil create -volname "$(APP_NAME)" -srcfolder dist/dmg-stage -ov -format UDZO dist/$(APP_NAME).dmg
	@rm -rf dist/dmg-stage
	@echo "Built dist/$(APP_NAME).dmg"

install-mac: bundle-mac
	@mkdir -p "$(HOME)/Applications"
	@rm -rf "$(HOME)/Applications/$(APP_NAME).app"
	@cp -R dist/$(APP_NAME).app "$(HOME)/Applications/$(APP_NAME).app"
	@echo "Installed ~/Applications/$(APP_NAME).app"

clean:
	rm -rf bin dist frontend/dist
