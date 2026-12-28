import { openAsBlob } from 'node:fs';
import MP3Tag from 'mp3tag.js';
import fs from 'fs';
import path from 'path';
import { workerData, parentPort } from 'worker_threads';
import { WebContents } from 'electron';

let myUrl = '';
let myKey = '';
let mySecret = '';

let currentGenres = '';
let mainWindow: WebContents;

let EXIT_FLAG = false;

//TODO: env or global variables
let allowedFileTypes: string[] = [];
const genreSeparator = '%';

let ignoredGenres = new Set();

//let user select
const folderLimit = 50;
let folderScanCount = 0;

var pathData: any[] = [];
var savedGenres = new Map();

const sleep = (m) => new Promise((r) => setTimeout(r, m));

const checkFileType = (path: path.PlatformPath, fileName: string) => {
  const type = path.extname(fileName);
  return allowedFileTypes.includes(type.slice(1));
};

const generateHash = (input: string): number => {
  let hash = 0;
  for (const char of input) {
    hash = (hash << 5) - hash + char.charCodeAt(0);
    hash |= 0;
  }
  return hash;
};
// convert given string to PascalCase
const pascalCase = (input: string): string => {
  const newString = input.replace(/(\w)(\w*)/g, function (g0, g1, g2) {
    return g1.toUpperCase() + g2.toLowerCase();
  });
  return newString;
};

async function fetchURL(baseUrl, params, attempt, key, secret) {
  const response = await fetch(`${baseUrl}${params}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Discogs key=${key}, secret=${secret}`,
      'User-Agent': 'AutoTag/1.0.0 (contact: mitchgoertzen@gmail.com)'
    }
  });

  const data = await response.json();

  folderScanCount++;
  let image: string | undefined = '';
  let tags: string[] | undefined = [];

  if (data.results && data.results.length > 0) {
    const genres = data.results[0].genre;
    const styles = data.results[0].style;
    image = data.results[0].thumb;
    tags = [...genres, ...styles];
  } else if (attempt < 1) {
    const newParams = params;
    newParams.set('type', 'release');
    [image, tags] = await fetchURL(baseUrl, newParams, ++attempt, key, secret);
  } else {
    //could not find genres, display in renderer
    console.log('cannot load results', data);
  }

  return [image, tags];
}

// load data from given discogs link using their api
async function loadWebpage(artist: string, album: string) {
  try {
    const params = new URLSearchParams({
      q: artist,
      type: 'master',
      release_title: album,
      key: myKey,
      secret: mySecret
    });

    const [image, tags] = await fetchURL(myUrl, params, 0, myKey, mySecret);

    const genres: string[] = [];

    if (tags !== undefined) {
      for (let i = 0; i < tags.length; i++) {
        var hasNumber = /\d/;

        // if tag name is not a number AND is not in ignore list,
        if (
          !hasNumber.test(tags[i]) &&
          !ignoredGenres.has(tags[i].replaceAll(' ', '').toLowerCase())
        ) {
          // convert to pascal case
          genres.push(pascalCase(tags[i]));
        }
      }
    }

    return [image, genres];
  } catch (error) {
    console.error('Main process fetch error:', error);
    throw error;
  }
}

async function getGenres(artist: string, album: string) {
  let newGenres = '';
  let image = '';

  await loadWebpage(artist, album).then((data) => {
    currentGenres = '';
    image = data[0];

    const genreResults = data[1];
    genreResults.sort();
    for (let i = 0; i < genreResults.length; i++) {
      if (i > 0) {
        currentGenres += genreSeparator;
      }
      currentGenres += genreResults[i].trim();
    }

    newGenres = currentGenres;
  });

  return [image, newGenres];
}

async function getDefaultGenres(filepath: string, folderHash: number) {
  const dir = await fs.promises.readdir(filepath, { withFileTypes: true });

  for (const file of dir) {
    if (checkFileType(path, file.name)) {
      const blob = await openAsBlob(filepath + file.name);
      const arrayBuffer = await blob.arrayBuffer();
      const mp3tag = new MP3Tag(arrayBuffer);
      mp3tag.read({
        id3v1: true,
        id3v2: true,
        mp4: true,
        aiff: true,
        aac: true,
        unsupported: false
      });

      if (mp3tag.tags.v2) {
        const artist = mp3tag.tags.v2.TPE1 ? mp3tag.tags.v2.TPE1 : mp3tag.tags.v2.TP1;
        const album = mp3tag.tags.v2.TALB ? mp3tag.tags.v2.TALB : mp3tag.tags.v2.TAL;

        const existingGenres = mp3tag.tags.v2.TCON ? mp3tag.tags.v2.TCON : mp3tag.tags.v2.TCO;
        let genreString: string = '';

        if (existingGenres) {
          genreString = existingGenres?.replaceAll(',', '%');
        }
        savedGenres.set(folderHash, genreString);
        return [artist, album];
      } else {
        break;
      }
    }
  }
}

function loadJsonFile(dataPath: string) {
  if (dataPath) {
    const filePath = path.join(dataPath, 'ignoredGenres.json');

    try {
      const rawData = fs.readFileSync(filePath, 'utf8');
      const jsonData = JSON.parse(rawData).ignore;
      return jsonData;
    } catch (err) {
      console.error('Error reading JSON file:', err);
    }
  }
}

async function run(
  window: WebContents,
  filePath: string,
  userDataPath: string,
  allowedTypes: string[],
  url: string,
  key: string,
  secret: string
) {
  EXIT_FLAG = false;
  mainWindow = window;

  allowedFileTypes = allowedTypes;

  myUrl = url;
  myKey = key;
  mySecret = secret;

  ignoredGenres = new Set(loadJsonFile(userDataPath));
  try {
    pathData = [];
    savedGenres = new Map();

    for (let i = 0; i < filePath.length; i++) {
      if (!(await getFolders(filePath[i], mainWindow))) {
        break;
      }
    }
    return pathData;
  } catch (e) {
    console.error('e', e);
  }
}

async function getFolders(filepath: string, mainWindow: WebContents) {
  filepath = filepath + '\\';
  const dir = await fs.promises.readdir(filepath, { withFileTypes: true });
  const folders = dir.filter((item) => !/(^|\/)\.[^\/\.]/g.test(item.name));
  const numFolders = folders.length;

  const start = Date.now();

  if (folderScanCount < folderLimit) {
    for (let i = 0; i < numFolders; i++) {
      const currentResult = folders[i];
      if (currentResult.isDirectory()) {
        await getFolders(currentResult.parentPath + currentResult.name, mainWindow);
      } else {
        if (currentResult.isFile()) {
          //TODO: more audio file types
          if (checkFileType(path, currentResult.name)) {
            const currentHash = generateHash(currentResult.name);
            //TODO: dont need to send folder? can only break when genre returns true?
            const [artist, album] =
              (await getDefaultGenres(currentResult.parentPath, currentHash)) ?? [];

            if (artist && album) {
              await getGenres(artist!!, album!!).then(async (result) => {
                let newGenres: string = '';
                const image = result[0];

                if (result[1]) {
                  newGenres = result[1];
                }
                // console.log('newGenres', newGenres);
                // console.log('savedGenres.get(currentHash)', savedGenres.get(currentHash));
                let totalGenres = newGenres;

                const saved = savedGenres.get(currentHash);

                if (saved != '') {
                  if (totalGenres !== '') {
                    totalGenres += '%';
                  }

                  totalGenres += saved;
                }

                mainWindow.send('recv-album', {
                  title: `${artist} - ${album}`,
                  genres: totalGenres,
                  album_art: image
                });

                pathData.push({
                  title: `${artist} - ${album}`,
                  path: currentResult.parentPath
                });

                const curr = Date.now();
                await sleep(1250 - (curr - start));
              });
            }

            break;
          }
        }
      }
    }
  } else {
    return false;
  }

  return true;
}

//generator function to retrieve files in given folder
async function* getFiles(filepath: string) {
  // load directory of given folder
  const dir = await fs.promises.readdir(filepath, { withFileTypes: true });
  // create list of only file names
  const entries = dir.filter((file) => !/(^|\/)\.[^\/\.]/g.test(file.name));
  const length = entries.length;

  for (let i = 0; i < length; i++) {
    const currentFile = entries[i];
    // only return files of type mp3 (more filetypes to be supported later)
    if (checkFileType(path, currentFile.name)) {
      yield { ...currentFile, path: filepath + currentFile.name };
    }
  }
}

const writeToJSON = (ignored: Set<string>, dataPath: string) => {
  //get file path for existing ignored list
  const filePath = path.join(dataPath, 'ignoredGenres.json');
  // get current ignore list from json file in user data
  const currIgnore = loadJsonFile(dataPath);
  // merge incoming and current ignore lists
  const newIgnore = currIgnore ? [...currIgnore, ...ignored] : [...ignored];

  //convert new ignore list to JSON format
  const newJSON = { ignore: newIgnore };
  let stringJS = JSON.stringify(newJSON);

  try {
    // overwrite ignore list with update values
    fs.writeFileSync(filePath, stringJS, { encoding: 'utf-8', flag: 'w' });
  } catch (e) {
    console.error('Failed to save file:', e);
  }
};

//TODO: folders,genreMap datatypes
async function saveGenres(
  folders: any[],
  genreMap: Map<number, any>,
  ignored: Set<string>,
  userDataPath: string
) {
  for (const folder of folders) {
    const albumID = generateHash(folder.title);
    const genreMapEntry = genreMap.get(albumID);
    if (genreMapEntry !== undefined) {
      if (genreMapEntry.size > 0) {
        const albumGenres = Array.from(genreMapEntry).join(',');
        let i = 0;
        for await (const file of getFiles(`${folder.path}`)) {
          if (EXIT_FLAG) {
            break;
          } else {
            if (file.name !== 'cover.jpg') {
              //TODO: send (Saving file #', i++) message to renderer
              const blob = await openAsBlob(file.path);
              const arrayBuffer = await blob.arrayBuffer();
              const mp3tag = new MP3Tag(arrayBuffer);
              mp3tag.read();
              mp3tag.tags.genre = albumGenres;
              mp3tag.save();
              fs.writeFileSync(file.path, mp3tag.buffer as Buffer);
            }
          }
        }
        //TODO: send (`${folder.title} has been saved`) message to renderer
      }
    }
  }

  if (ignored.size > 0) {
    writeToJSON(ignored, userDataPath);
  }

  return 'DONE';
}

function setQuit(value: boolean) {
  EXIT_FLAG = value;
}

const main = () => {
  if (workerData) {
    const { folders, genres, ignored, userDataPath } = workerData;
    saveGenres(folders, genres, ignored, userDataPath).then(() => {
      parentPort!!.postMessage({ message: 'done :)' });
    });
  }
};

main();

export { run, setQuit };
