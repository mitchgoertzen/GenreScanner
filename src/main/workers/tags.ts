import { openAsBlob } from 'node:fs';
import MP3Tag from 'mp3tag.js';
import * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import { workerData, parentPort } from 'worker_threads';
import { WebContents } from 'electron';

let read = 0;
let currentAlbum = '';
let currentArist = '';
let currentGenres = '';
//let currentHash = -1;
let mainWindow: WebContents;

let EXIT_FLAG = false;

//TODO: env or global variable
const genreSeparator = '%';
let ignoredGenres = new Set();

const count = 9999;
let index = 0;

const folderLimit = 50;
const maxRetryAttempts = 5;

//var albumData: any[] = [];
var pathData: any[] = [];
var savedGenres = new Map();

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

async function fetchURL(baseUrl, params, attempt) {
  // console.log('baseUrl', baseUrl);
  // console.log('params', params);

  const key = 'DggAfNLHOQkhyRuYaUQJ';
  const secret = 'NhXUmVrTiGfElZQpoHEKoDGyKZZSpmVS';
  const response = await fetch(`${baseUrl}${params}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Discogs key=${key.trim()}, secret=${secret.trim()}`,
      'User-Agent': 'AutoTag/1.0.0 (contact: mitchgoertzen@gmail.com)'
    }
  });

  // console.log('response', response);

  // console.log('\n');
  const data = await response.json();
  let tags: string[] = [];

  if (data.results.length > 0) {
    //   console.log('data.results.length', data.results.length);
    const genres = data.results[0].genre;
    const styles = data.results[0].style;
    // console.log('1');
    // console.log('genres', genres);
    // console.log('styles', styles);

    tags = Array.from(new Set<string>([...genres, ...styles]));
  } else if (attempt < 1) {
    // console.log('2');
    // console.log('attempt', attempt);
    // console.log('retrying once');
    const newParams = params;
    newParams.set('type', 'release');
    tags = await fetchURL(baseUrl, newParams, ++attempt);
  } else {
    // console.log('3');
    //console.log('failed', params);
  }

  // console.log('4');
  return tags;
}

// load data from given discogs link using their api
async function loadWebpage(artist: string, album: string) {
  const key = 'DggAfNLHOQkhyRuYaUQJ';
  const secret = 'NhXUmVrTiGfElZQpoHEKoDGyKZZSpmVS';
  const baseUrl = `http://api.discogs.com/database/search?`;
  const params = new URLSearchParams({
    type: 'master',
    artist: artist,
    release_title: album,
    key: key.trim(),
    secret: secret.trim()
  });

  try {
    let tags: string[] = await fetchURL(baseUrl, params, 0);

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
          //     console.log('push');
          genres.push(pascalCase(tags[i]));
        }
      }
    }
    // console.log('displayedGenres', genres);

    return genres;
  } catch (error) {
    console.error('Main process fetch error:', error);
    throw error;
  }
}

//TODO: if more than one hyphen exists, save all version of artist - artist (eg. Dinosaur Pile-Up - albumname)

// separate folder name into album and artist (only works for one format currently: 'Artist - Album')
function parseFolderName(folder: string) {
  let artist = '';

  let c = folder.slice(0, 1);
  do {
    artist += c;
    folder = folder.slice(1);
    c = folder.slice(0, 1);
  } while (c !== '-');

  currentArist = artist.trim();
  currentAlbum = folder.slice(1).trim();
  console.log('album:', currentAlbum);
}

async function getGenres(artist: string, album: string) {
  let newGenres = '';

  await loadWebpage(
    artist,
    album
    //   , {
    //   lowerCaseTags: true,
    //   lowerCaseAttributeNames: true
    // }
  ).then((data) => {
    // console.log('data', data);
    currentGenres = '';
    data.sort();
    for (let i = 0; i < data.length; i++) {
      if (i > 0) {
        currentGenres += genreSeparator;
      }
      currentGenres += data[i].trim();
    }

    newGenres = currentGenres;
  });

  return newGenres;
}

async function getDefaultGenres(filepath: string, folderHash: number) {
  const dir = await fs.promises.readdir(filepath, { withFileTypes: true });

  for (const file of dir) {
    if (path.extname(file.name) === '.mp3') {
      const blob = await openAsBlob(filepath + file.name);
      const arrayBuffer = await blob.arrayBuffer();
      const mp3tag = new MP3Tag(arrayBuffer);
      mp3tag.read();
      const existingGenres = mp3tag.tags.v2!!.TCON?.split(', ') ?? [''];
      savedGenres.set(folderHash, existingGenres.join('%'));

      // console.log('existing genres', existingGenres);
      // console.log('joined genres', existingGenres.join('%'));

      if (mp3tag.tags.v2) {
        currentAlbum = mp3tag.tags.v2.TALB!!;
        currentArist = mp3tag.tags.v2.TPE1!!;
        return [mp3tag.tags.v2.TPE1, mp3tag.tags.v2.TALB];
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

async function run(window: WebContents, filePath: string, userDataPath: string) {
  EXIT_FLAG = false;
  mainWindow = window;

  ignoredGenres = new Set(loadJsonFile(userDataPath));
  try {
    // albumData = [];
    pathData = [];
    savedGenres = new Map();

    for (let i = 0; i < filePath.length; i++) {
      await getFolders(filePath[i], mainWindow);
    }

    console.log('pathData', pathData);
    return pathData;
  } catch (e) {
    console.error('e', e);
  }
}
const sleep = (m) => new Promise((r) => setTimeout(r, m));

async function getFolders(filepath: string, mainWindow: WebContents) {
  filepath = filepath + '\\';
  // console.log('getfolder filepath', filepath);
  const dir = await fs.promises.readdir(filepath, { withFileTypes: true });
  const folders = dir.filter((item) => !/(^|\/)\.[^\/\.]/g.test(item.name));
  const numFolders = folders.length > folderLimit ? folderLimit : folders.length;

  const start = Date.now();

  for (let i = 0; i < numFolders; i++) {
    const currentResult = folders[i];
    if (currentResult.isDirectory()) {
      //  console.log('recurse on', currentResult.parentPath + currentResult.name);
      await getFolders(currentResult.parentPath + currentResult.name, mainWindow);
    } else {
      if (currentResult.isFile()) {
        const type = path.extname(currentResult.name);

        if (type === '.mp3') {
          //   console.log('get file info for', currentResult.parentPath);

          const currentHash = generateHash(currentResult.name);
          //TODO: dont need to send folder? can only break when genre returns true?
          const [artist, album] =
            (await getDefaultGenres(currentResult.parentPath, currentHash)) ?? [];

          // console.log('currentArist', artist);
          // console.log('currentAlbum', album);
          // console.log('currentHash', currentHash);
          // console.log('savedGenres', savedGenres.get(currentHash));

          await getGenres(artist!!, album!!).then(async (result) => {
            // console.log('genres loaded');
            // console.log('result', result);
            let newGenres: any;
            if (result !== '') {
              // console.log('send new genres to render');
              // console.log(`title should be ${artist} - ${album}`);
              // console.log('genres should be', result);
              // mainWindow.send('recv-album', );

              newGenres = result;
            } else {
              // console.log('send existing genres to render');
              // console.log(`title should be ${artist} - ${album}`);
              // console.log('genres should be', savedGenres.get(currentHash));
              //  mainWindow.send('recv-album');
              newGenres = savedGenres.get(currentHash);
            }

            mainWindow.send('recv-album', {
              title: `${artist} - ${album}`,
              genres: newGenres
            });

            //  albumData.push();
            pathData.push({
              title: `${artist} - ${album}`,
              path: currentResult.parentPath
            });

            const curr = Date.now();
            console.log(`${curr - start} ms elapsed`);
            console.log(`waiting ${1000 - (curr - start)} more ms`);
            await sleep(1000 - (curr - start));
          });

          break;
        }
        //  console.log('\n');
      }
    }
  }

  //TODO: deal with folders insde album (ie: disc 1 disc 2)
  // for (let i = 0; i < numFolders && i < folderLimit; i++) {
  //   const currFolder = folders[i];
  //   folderPaths.push({ path: filepath, album: currFolder.name });

  //   console.log('scanning', currFolder.name);
  //   if (index++ === count) {
  //     break;
  //   }
  //   //parseFolderName(currFolder.name);

  //   currentHash = generateHash(currFolder.name);

  //   await getDefaultGenres(`${filepath}${currFolder.name}/`);

  //   console.log('currentArist', currentArist);
  //   console.log('currentAlbum', currentAlbum);
  //   console.log('savedGenres', savedGenres.get(currentHash));

  // parentPort!!.postMessage(albumData);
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
    if (path.extname(currentFile.name) === '.mp3') {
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
  console.log('genreMap', genreMap);
  console.log('folders', folders);

  for (const folder of folders) {
    const albumID = generateHash(folder.title);
    const genreMapEntry = genreMap.get(albumID);
    console.log('genreMapEntry', genreMapEntry);
    if (genreMapEntry !== undefined) {
      if (genreMapEntry.size > 0) {
        const albumGenres = Array.from(genreMapEntry).join(',');
        console.log('albumGenres', albumGenres);
        console.log(`Saving ${folder.title}`);

        //  const folderFiles = getFiles(`${folder.path}${folder.album}/`);
        //  const fileCOunt = folderFiles.;

        // console.log(`file length:`, folderFiles);
        let i = 0;
        for await (const file of getFiles(`${folder.path}`)) {
          if (EXIT_FLAG) {
            break;
          } else {
            if (file.name !== 'cover.jpg') {
              console.log('Saving file #', i++);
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

        console.log(`${folder.title} has been saved`);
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
