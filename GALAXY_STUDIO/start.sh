#!/usr/bin/env bash
set -e
# Install dependencies once from cPanel/SSH before starting the app:
# npm install --omit=dev
exec npm start
