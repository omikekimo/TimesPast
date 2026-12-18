Times Past: Historical Analysis Engine


--------------------------------------

Instructions for use:

install node.js

Prepare the app for first use by navigating to the main root folder of the app and running `npm install`.

then run `npm run dev` from that folder to start the app. Use the localhost url provided in the terminal to access the app in your browser.

--------------------------------------

Times Past is an app which allows you to find and store data with a geo-spatial and temporal control set which allows you to scroll through time and watch events unfold on a map. Currently it can search Wikidata, RDAP, ERA5 and other public datasets for data and create graphical analogues for them on a map which appear in their correct location. A timeline  with scrolling features allows you to narrow down the range of time you are seeing data for. Grouped pins and polygons are joined on the map by lines and shading and are navigable chronologically providing you with the when and where immediately understandable in a visual way. An annotation system allows the addition of data that does not fit neatly in the geo-spatial system. Most importantly you can add custom pins an notes which contain data you want to be included.

The app does not store data of any kind on a server, including user data. Saving your data is handled exclusively by the user handling the import and export of .csv or .json files. You can create whole timelines from data entered into a spreadsheet that you create in most spreadsheet software. Local storage that belongs to you allows your browser to store persistent sessions.

There are features that are currently planned but un-built, I may publish a road map soon but now that I have the import/export data exchange working and the custom data entry it is now just about usable. I hope that if you try it and have a thing in mind that you wish it did or you have found a bug, that you will tell me, or you would join me and help so that I can make things faster.

The mission statement is to create, as a community, a free and open source application that graphically depicts historical information for the purpose of rapid analysis. The aim is to have a map or other display (globe?)  with an overarching time line control incorporating the span of earth’s history. This time line can incorporate user defined graphically plotted sub time lines that track the consequences of an event or the progress of an entity such as a person or an object or phenomena through both time and space.

[if this is useful you could buy me a coffee](https://www.patreon.com/cw/timespast)
