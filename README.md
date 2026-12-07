Discord only lets a program show Rich Presence if it's registered as an "application". Registering is free and takes about a minute. It just gives you a name and an ID.

Right now your profile says "Playing Brave Browser" because Discord detected the Brave app on your PC. With custom Rich Presence, Discord needs to know who is sending the status, and that's what the app is for:

The app's name is what appears after "Playing". Name it "Brave Browser" and it looks like your current card.
The Application ID (also called Client ID) is a long number. You paste it into the companion's config.json so Discord knows the presence comes from your app.

How to create it

Go to discord.com/developers/applications and log in with your Discord account.
Click New Application (top right).
Name it Brave Browser, accept the terms, and click Create.
On the General Information page, copy the Application ID. That's the number you give the companion app.
Optionally, upload an app icon (a Brave logo works well).
If you want the small Brave logo on the status, look for Rich Presence → Art Assets in the sidebar and upload the image there with a short name like brave. Discord changes its menu layout from time to time, so the exact label may differ slightly.

