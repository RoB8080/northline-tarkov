# Northline progress codes v1

Settings → Updates & Data → Progress code transfers the three mode profiles. Codes are reversible and private to the player by convention. CRC32 detects accidental corruption but does not provide encryption or proof of origin. Exchange codes only between trusted devices.

A preview compares each profile before writing. Merge keeps local decisions on conflicts, unions objective and skip lists, and takes the higher level or count. Replace restores all three profiles, including empty slots. In either mode, preferences stay local unless explicitly selected in the preview. A subsequent local log update may supersede imported log evidence. Neither method changes raid history, directory permissions, or device settings. Use Export JSON for a backup that includes saved raids, routes and notes. Older JSON backups without raids preserve the destination history.

## Frame

The text is `NL:` followed by unpadded Base64URL of the frame. The first byte is version 1. Byte 1 has bit 0 set only when the entire TLV body is compressed with raw DEFLATE. Other bits are reserved and must be zero. A big-endian IEEE CRC32 of both header bytes and the transmitted body terminates the frame.

An uncompressed body is at most 1 MiB. Each block starts with a one-byte tag and an unsigned LEB128 byte length. Integer fields are unsigned LEB128 unless specified. Unknown blocks are skipped, absent blocks use defaults, and duplicate known blocks are invalid.

* Optional tag 1 contains one mode byte (PvE 0, regular 1, season 2) and one language byte (zh-CN 0, en 1). Its extended form adds a flags byte (trail, BTR, filter dock, winter, three bits for cut radius minus 18, coordinates present), one palette byte, a 24-bit layer mask and a 16-bit loot mask (little endian), and a placement byte. Optional X and Y coordinates are big-endian float64. Remaining bytes are 12-byte document IDs. The permanent bit order is defined in `ui/portable-settings.ts`.
* Tag 2 holds length-prefixed UTF-8 strings for IDs outside the shared catalog. References start at 1048576. Lower indices refer to the permanent zero-based array in `ui/progress-ids.json`. Run `node scripts/progress-ids.mjs` to append new IDs after a catalog update. Never delete, reorder or reuse an index, including for retired content. When extending the table, add a test for the new prefix digest while retaining existing checks.
* Mode tags start at 16, 32 and 48 in mode order. Add the following offsets.

| Offset | Payload |
| --- | --- |
| 0 | One flags byte. Bits 0–1 encode auto, BEAR, USEC or all. Bit 2 adds PMC level, bit 3 adds big-endian float64 Fence standing. |
| 1, 2 | Trader and hideout levels as ID/value pairs. |
| 3, 4, 5 | Manual active, done, pending tasks. Sorted indices, first absolute then deltas. |
| 6, 7 | Ordered skipped and checked IDs. |
| 8 | Optional sparse item counts as ID/value pairs. |
| 9–12 | Active, done, failed and objective evidence as ID lists, without raw events. |

Task prerequisites and item needs are derived from these records and the current catalog. Derived results are never frozen in the code.
