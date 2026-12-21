# Checks to do on the real Windows laptop

The automated tests run in Chromium on Linux with a stand-in video page, because the build machine cannot reach YouTube. These checks need the real laptop and real YouTube. Write the results in TEST-REPORT.md.

Before you start, set the rule to 1 minute of video and 1 to 2 minutes of learning so each check is quick. Set it back afterwards.

| # | Check | What should happen | Result |
|---|---|---|---|
| 1 | Install from the zip with Load unpacked | Parent page opens | |
| 2 | Create PIN, write down the code, add two children | Both saved | |
| 3 | Open YouTube, choose a child, play a video for 1 minute | Countdown with the right name, minutes and subject | |
| 4 | Pause for a while, then play | Paused time is not counted (see the toolbar popup) | |
| 5 | Switch to another tab while the video plays | Not counted | |
| 6 | Press Windows+L while the video plays, wait, unlock | Locked time is not counted | |
| 7 | Close the lid (sleep) during a video, wake it | Sleep is not counted | |
| 8 | Let the countdown finish | Video pauses, learning opens | |
| 9 | During learning, open YouTube in a new tab | It goes to learning instead | |
| 10 | Younger child: does each question get read aloud? Is the voice British English? | Yes | |
| 11 | Get answers wrong | Clue, then worked example, then moves on | |
| 12 | Answer 4 by yourself | Finishes early | |
| 13 | Back to my video | Same video, same place, waits for play | |
| 14 | Close Chrome during learning and open it again | Learning carries on, not restarted | |
| 15 | Restart the laptop during learning | Same as above | |
| 16 | Parent override: skip learning | Back to video, logged in the report | |
| 17 | Reach the daily limit | "That's all the video for today" | |
| 18 | Report and CSV export | Totals match what happened | |
| 19 | Forgot PIN with the recovery code | New PIN works | |
| 20 | Right now shows "Counting" while a video plays, and a reason when paused | Matches what is happening | |
| 21 | Weekly email: save your address, press "Send this to my email now" | Email app opens with the report, you can send it | |
| 22 | Set the report day to today, wait a minute | Windows notification appears, clicking it opens the report | |
| 23 | Birthday drop-downs: years 1988 to this year, 31 February refused | As described | |
| 24 | Child in Years 4 to 6: tick Reasoning, save, watch until learning | Reasoning takes its turn with Maths and English | |
| 25 | Shape puzzles at 100%, 125% and 150% display scaling | Shapes and letters A to D are clear and easy to tap | |
| 26 | Toolbar button > Practise > Beat your own best, answer all 10 | "Your first best!" appears, and the best shows in the Report | |
| 27 | During and after extra practice, check Right now | Video time and the daily total have not changed | |
| 28 | Type a large answer such as 4,320 | Marked right with or without the comma | |
| 29 | Add this week's school spellings, start an English session | The words come up first, the voice says the word | |
| 30 | Set a topic to Skip, another to Focus | Skipped topic never appears, focus topic comes first | |
| 31 | Allow LearnLoop in Incognito, open YouTube in Incognito | Time is counted. The Close the gaps warning disappears | |
| 32 | Run close-the-gaps.reg, restart Chrome, open chrome://policy | Incognito, Guest mode and Add person are off. Run the undo file afterwards | |
| 33 | Load LearnLoop in Microsoft Edge and repeat checks 1 to 10 | Same behaviour as Chrome | |
| 34 | Star Runners: toolbar button > Star Runners > Play, allow the camera | Chrome asks once. The ready screen shows the camera picture with dots on the body | |
| 35 | One child stands back with knees showing, hands up | Countdown starts, then the race | |
| 36 | Jump, duck, step left and right, run on the spot | Each move shows in the game within about a second. Running on the spot speeds up the runner | |
| 37 | Two children side by side | Left child is player 1, right child is player 2. Parents watching from behind are ignored | |
| 38 | Turn the laptop camera light off by closing the game tab | Camera light goes off | |
| 39 | Parent turns Star Runners off in Data and PIN | Button gone from the toolbar menu and the end-of-day screen | |
| 39a | Turn on move breaks for one child with 5 minutes of video between breaks. Watch, finish the learning | "Now let's move!" appears. YouTube stays paused until the break ends | |
| 39b | In the move break, move for the goal time | "Brilliant moving!" and "Back to my video" returns to the same video and place | |
| 39c | In the move break, stand still or walk away | The break ends at the time limit and the video comes back. Nothing is counted as moving | |
| 39d | Block the camera, then start a move break | A one-minute stretch, then back to the video | |
| 40 | Memory and smoothness during a race on the 4 GB laptop | Note Chrome Task Manager memory and whether the run looks smooth | |

## Measuring memory on the 4 GB laptop

1. Close other apps. Open Chrome with YouTube playing a video.
2. Press **Shift+Esc** in Chrome to open Chrome's Task Manager. Note the memory for **Extension: LearnLoop** and for the YouTube tab.
3. Open Windows Task Manager (**Ctrl+Shift+Esc**) > **Performance** > **Memory** and note "In use".
4. Repeat during a learning session (the learning tab replaces the YouTube tab).

Provisional targets: under 150 MB for LearnLoop while monitoring and under 250 MB during learning. Record what you actually see.
