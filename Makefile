.PHONY: demo verify verify-sdks

demo:
	go run ./cmd/pingrove -demo

verify:
	go vet ./...
	go test -count=1 ./...

verify-sdks:
	PINGROVE_TEST_SDKS=1 go test -count=1 -v ./sdk
