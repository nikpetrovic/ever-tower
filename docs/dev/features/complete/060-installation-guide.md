# 060: Installation guide

**Status:** done (EVRTWR-060-FEAT, 26 December 2026), approved by the user

Marks: **[user]** was said by the user, **[call]** is my choice.

## Why

The steps for the installation, such as those for GitHub Copilot, were only in a chat and in the README. They are needed for future installations, as nicely formatted HTML that can be opened from the app **[user]**.

## What is built

- One page, `src/web/public/guide/index.html`: install, connect Claude Code, GitHub Copilot and pi, update, run in the background, back up, solve problems, remove.
- **Installation guide** in the menu, under "Help", opens it in a new tab **[call]**.
- Plain HTML without outside files, so it also opens as a file: whoever installs EverTower can't open the app yet **[call]**.
- A "Copy" button on every command.
- The README links to it.

## Kept correct

Tests check that the example of the settings file loads, that every command exists, that the Copilot version is the one the setup asks for, and that quoted messages are the real ones. The steps and the problems come from a fresh installation in a temporary folder.

## Not part of this

A guide for daily use (that stays in the README), and Windows or Linux, which weren't tested.
