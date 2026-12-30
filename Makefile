.PHONY: setup dev build check ui bench live

setup:
	pnpm install --frozen-lockfile
	pnpm bootstrap

dev:
	pnpm dev

build:
	pnpm build
	pnpm contracts build

check:
	pnpm check

ui:
	pnpm test:ui

bench:
	pnpm bench

live:
	pnpm live
