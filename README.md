Discord only lets a program show Rich Presence if it's registered as an "application". Registering is free and takes about a minute. It just gives you a name and an ID.

Right now your profile says "Playing Brave Browser" because Discord detected the Brave app on your PC. With custom Rich Presence, Discord needs to know who is sending the status, and that's what the app is for:

The app's name is what appears after "Playing". Name it "Brave Browser" and it looks like your current card.
The Application ID (also called Client ID) is a long number. You paste it into the companion's config.json so Discord knows the presence comes from your app.

How to create it

1)Go to discord.com/developers/applications and log in with your Discord account.

2)Click New Application (top right).

3)Name it Brave Browser, accept the terms, and click Create.

4)On the General Information page, copy the Application ID. That's the number you give the companion app.

5)Optionally, upload an app icon (a Brave logo works well).

6)If you want the small Brave logo on the status, look for Rich Presence → Art Assets in the sidebar and upload the image
there with a short name like brave. Discord changes its menu layout from time to time, so the exact label may differ slightly.

