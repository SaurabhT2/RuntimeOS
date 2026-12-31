# RuntimeOS autonomous roadmap execution handoff

**Updated:** 2026-12-31  
**Repository:** SaurabhT2/RuntimeOS  
**Purpose:** Let another ChatGPT/agent window continue roadmap engineering independently, using repository evidence and existing decisions rather than asking the user to restate the strategy or perform routine engineering steps.

## 1. Mandatory session bootstrap

1. Resume the persistent Vercel named sandbox mcp-desktop-b6be35711450b6d0-s1 in project prj_KozDXHZHGz8LhniUClFvG3Fchryf, team team_tnJzQCl7MqB11WKt1vWgnLEt. Do not create a replacement unless the existing sandbox is genuinely unrecoverable.
2. Work in /vercel/RuntimeOS, repository https://github.com/SaurabhT2/RuntimeOS.
3. Before editing, inspect git status --short --branch, git rev-parse HEAD, git log -5 --oneline, node --version and pnpm --version.
4. Fetch origin and reconcile divergence deliberately. Inspect all uncommitted work before resetting or cleaning. Never discard user/prior-agent changes merely to obtain a clean tree.
5. Follow the repository main-only operating rule; keep commits atomic and reviewable.
6. Read this handoff, the applicable requirement process note, docs/roadmap/90-percent-completion-plan.md, current architecture, relevant source/tests and recent CI evidence.

The named sandbox is persistent, but sessions can stop or expire. Resume it when needed. GitHub is the durable source of truth: publish important work and never rely only on a sandbox snapshot.

## 2. Existing process¶»§q«^tÙ•É¥™äÕÉÉ•¹ĞÍ½ÕÉ”…¹$É…Ñ¡•ÈÑ¡…¸‰±¥¹‘±ä½Áå¥¹œ¡¥ÍÑ½É¥…°…ÍÍÕµÁÑ¥½¹Ì¸((ŒŒ€Ì¸½¹Í½±¥‘…Ñ•H´ÀÄ½H´ÀÈ½H´ÀÌÁ½Í¥Ñ¥½¸()ğI•ÅÕ¥É•µ•¹Ğ€€€€€€€€€€€€€€€€€€€€ğ%µÁ±•µ•¹Ñ…Ñ¥½¸…¹•Ù¥‘•¹”€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€ğÕÉÉ•¹Ğ¥¹Ñ•ÉÁÉ•Ñ…Ñ¥½¸€€€€€€€€€€€€€€€€€€ğI•µ…¥¹¥¹œÅÕ…±¥™¥…Ñ¥½¸€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€€ğ)ğ€´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´ğ€´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´ğ€´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´ğ€´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´´ğ)ğH´ÀÄƒŠP‘ÕÉ…‰±”µ½‘•°É•¥ÍÑÉä€€ğAH€ŒÄÄ°µ•É”½µµ¥ĞÌÙ‘™…‘Ñ”ÔÍ‰„ääĞÈÄÕÌÜÙ•ˆÉ˜ÄÈÑ˜ÌÁ”İ‘„ÜÜìÑ¥½¹ÌÉÕ¸€ŒÈäĞ€¼%€ÔÈäÄÔàĞÌÀĞÜÁ…ÍÍ•°¥¹±Õ‘¥¹œ•á•ÕÑ•A½ÍÑÉ•ME0€ÄØ¥¹Ñ•É…Ñ¥½¸Ñ•ÍĞ€€€€€€€€€€€€€€€€€€€€€€€ğ%µÁ±•µ•¹Ñ•ìÙ…±¥‘…Ñ¥½¸¹½Ğ™Õ±±ä±½Í•ğQ¡”H´ÀÄÁÉ½•ÍÌ¹½Ñ”É•½É‘ÌÍ¡•µ„µÅÕ…±¥™¥…Ñ¥½¸…¹ÁÉ½‘ÕÑ¥½¸µ‘•Á±½åµ•¹Ğ•Ù¥‘•¹”…Ù•…ÑÌ¸¼¹½Ğµ…É¬YI%%Õ¹Ñ¥°±½Í•¸ğ)ğH´ÀÈƒŠP‘ÕÉ…‰±”É•‘•¹Ñ¥…°ÍÑ½É”ğ½µµ¥Ğ‰…„ÈÔìÑ¥½¹ÌÉÕ¸€ŒÌÀÀÁ…ÍÍ••¹ÉåÁÑ•Á•ÉÍ¥ÍÑ•¹”°Ñ•¹…¹Ğ¥Í½±…Ñ¥½¸°LÉ½Ñ…Ñ¥½¸°•áÁ¥Éä°É•Ù½…Ñ¥½¸°µ¥É…Ñ¥½¸½±•…äÁÉ•Í•ÉÙ…Ñ¥½¸…¹Í•Á…É…Ñ”µÁÊÚîÆ­yÖöÖ÷W2W†V7WF–öâ6öçG&7B(	BFòæ÷BW6‚&÷WF–æRv÷&²FòF†RW6W  ¥F†RvVçB÷vç2F†RVæv–æVW&–ærÆö÷âFòæ÷B6²F†RW6W"v†–6‚f–ÆRFò–ç7V7BÂv†–6‚6öÖÖæBFò'VâÂ†÷rFòFV'Vræ÷&ÖÂ4’f–ÇW&RÂ÷"FòW&f÷&Ò&÷WF–æR6†VÆÂôv—D‡V"÷W&F–öç2F†B6öææV7FVBFööÇ26âW&f÷&ÒâFòæ÷Bv—Bf÷"7FWÖ'’×7FWF—&V7F–öâv†VâF†R&WVW7FVB66÷R—2WFöæöÖ÷W2&öFÖW†V7WF–öâà ¤f÷"V6‚÷Vâ&WV—&VÖVçC  £â¢¤F—66÷fW#¢¢¢&VB6æöæ–6Â66WFæ6R7&—FW&–æB–ç7V7B–×ÆVÖVçFF–öâÂ6ö×÷6—F–öâ&ö÷G2Â6öæf–rÂÖ–w&F–öç2ÂFW7G2Â4’v÷&¶fÆ÷ræBv—B†—7F÷'’à£"â¢¥Æã¢¢¢–FVçF–g’F†R7GVÂ66WFæ6RvÂÆ–¶VÇ’&ö÷B6W6RÂffV7FVBf–ÆW2ÂFWVæFVæ6–W2Â&—6·2æBF&vWFVBFW7B7G&FVw’â&VfW"Wf–FVæ6RÖ&6VBf—†W2÷fW"7V7VÆF—fRG&–ÂÖæBÖW'&÷"à£2â¢¤–×ÆVÖVçC¢¢¢6ö×ÆWFRF†R6öFRÂ66†VÖÂ6öæf–rÂFW7G2æBFö72VæB×FòÖVæBâ&W6W'fR&6†—FV7GW&RæB&6·v&G26ö×F–&–Æ—G’VæÆW7266WFæ6R&WV—&W26†ævRà£Bâ¢¥fÆ–FFS¢¢¢'Vâfö7W6VBFW7G2f—'7BÂF†Vâf÷&ÖBÂFWVæFVæ7’w&‚Â'V–ÆBÂÆ–çBÂG—V6†V6²æBgVÆÂ6÷fW&vRô4’2&÷&–FRâW†W&6—6R&VÂ6W'f–6RÖ&6¶VBFW7G2v—F‚&WV—&VB6W'f–6W2æBVçf—&öæÖVçBf&–&ÆW2à£Râ¢¤F–væ÷6S¢¢¢&VB&VÆWfçBÆöw2Â—6öÆFRF†Rf–Æ–ærÆ–W"æBf—‚&ö÷B6W6RâFòæ÷BvV¶Vâ76W'F–öç2ÂF‡&W6†öÆG2ÂFVæçB—6öÆF–öâ÷"66WFæ6R7&—FW&–§W7BFòÖ¶R4’w&VVâà£bâ¢¥&÷fR6Æ÷7W&S¢¢¢&R×'VâffV7FVBFW7G2æBgVÆÂ4’gFW"F†Rf–æÂ6öFR6†ævRâ–ç7V7B¦ö"7FW2æBFW7B6÷VçG2Fò&÷fR7&—F–6ÂFW7G2W†V7WFVB&F†W"F†â6¶—VBà«kºwµçZ[™B‚‹H
Š”[›™YŠŠˆ›È[\[Y[][Ûˆ]šY[˜ÙK‚‹H
Š’[ˆ›ÙÜ™\ÜÎŠŠˆ[\[Y[][Ûˆ[˜ÛÛ\]HÜˆÚ[™Ú[™Ë‚‹H
Š’[\[Y[YŠŠˆÛİ\˜ÙKØÛÛ™šYËÛZYÜ˜][Ûˆ^\İË]™\]Z\™Y˜[Y][Ûˆ\È[˜ÛÛ\]K‚‹H
Š•˜[Y]YŠŠˆ™[]˜[XØÙ\[˜ÙH\İÈ^Xİ]Y[™\ÜÙYÈ^XÚ]HY[YH[H[\İYÜš]\šXK‚‹H
Š•‘T’Q’QQÈÛÜÙYŠŠˆ]™\H™\ÜÚ]ÜK[]™[XØÙ\[˜ÙHÜš]\š[Ûˆ\È^Xİ]Y]šY[˜ÙH[™H›ØYX\ÛÜİ\™H[H\ÈY]‚‹H
Š›ØÚÙY
^\›˜[
NŠŠˆ\ÙHÛ›H›ÜˆHÛÛ˜Ü™]H[˜]˜Z[X›H\[™[˜ŞKİXÚ\ÈH™\]Z\™Y›ÙXİ[Ûˆ˜][[™Ú[ØÜ™Y[X[ˆÛÛ[YH[[™\[™[ÛÜšÈ[™İ]H^XİHÚ]\ÈZ\ÜÚ[™È[™ÚH^\İ[™ÈÛÛ›™XİYÛÛÈØ[››İØZ[ˆ]ˆÜ™[˜\H[™Ú[™Y\š[™È[˜Ù\Z[H\È›İH\Ù\ˆ›ØÚÙ\‹‚‚HÜ™Y[ˆÛÜšÙ›İÈİ[[X\H\È[œİY™šXÚY[ˆÛÛ™š\›H\İYÛÛ[Z]›Øˆİ\Ë\İ˜[Y\ËØÛİ[ËÙ\šXÙHX[[š\›Û›Y[›ÜYØ][Û‹ZYÜ˜][ÛœÈ[™\Y˜XİËˆ\İ[™İZ\Ú[š][YÜ˜][Û‹ÚÚ\YØØ[[™ÒH\İËˆÈ›İÛZ[H›ÙXİ[Ûˆ\Ş[Y[Üˆ]™H^\›˜[\Ş\İ[H˜[Y][Ûˆ˜\ÙYÛ›HÛˆ\ÜÜØX›HÒH[™œ˜\İXİ\™K‚‚ˆÈÈ‹ˆ˜[Y][Ûˆ˜\Ù[[™B‚•\ÙHXİX[™\ÜÚ]ÜHØÜš\ÎÈ[ˆ›Øİ\ÙYXÚØYÙH\İÈš\œİ‚‚ˆœH›Ü›X]˜ÚXÚÂˆœHÜ˜\˜ÚXÚÎ˜ÚBˆœHZ[ˆœH[ˆœH\XÚXÚÂˆœH\İ˜Ûİ™\˜YÙB‚‘›ÜˆÜİÜ™TÔSÔ™Y\ËÕ˜][X˜XÚÙY\İËÛÛ™š\›HHÙ\šXÙH\È›İš\Ú[Û™Y[™X[H[™]HÛÛ›™Xİ[Ûˆ[š\›Û›Y[™XXÚ\ÈHXÚØYÙH›ØÙ\ÜËˆHÚÚ\Y[YÜ˜][Ûˆ\İ\È›İH\ÜË‚‚ˆÈÈËˆİX\™˜Z[Â‚‹H›Û-®éÜj×ossible.
- Do not repeatedly rerun unchanged failures. Extract the failure, trace root cause, make a targeted correction, then rerun.
- Avoid broad unrelated refactors while closing a requirement.

## 8. End-of-session report

Report:

1. Requirement(s) closed and exact status.
2. Main commit SHA / PR URL.
3. CI run number, run ID and URL; identify tested SHA.
4. Key test suites and executed/pass/skip counts.
5. Remaining gaps/external blockers or none.
6. Process note and roadmap files updated.
7. Next requirement autonomously selected and its dependency/reason, unless programme scope is complete.

The user should not have to reconstruct the work or repeat the strategy in another window. Keep this handoff and the per-requirement process notes current after every meaningful completion.
