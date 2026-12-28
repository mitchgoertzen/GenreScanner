import { useEffect, useState, useCallback } from 'react';
import GenreWidget from '../widgets/genreWidget';
import generateHash from '../../../util/util';
import React from 'react';

declare global {
  interface Window {
    electron: any;
    api: any;
  }
}

const genreSeparator = '%';

function AlbumsScreen({ onEnd }) {
  const [scanComplete, setScanComplete] = useState<boolean>(false); // status of genre check for all albums
  const [saveEnabled, setSaveEnabled] = useState<boolean>(false); // save button will only be enabled if at least 1 folder has been scanned
  const [saving, setSaving] = useState<boolean>(false); // saving genres to song files in progress
  const [scannedAlbums, setScannedAlbums] = useState<any>([]); // currently scanned albums

  const [albumBeingEditing, setAlbumBeingEdited] = useState<number>(-1); // currently scanned albums

  // remove white space from start of string
  function ltrim(str: string) {
    if (!str) return str;
    return str.replace(/^\s+/g, '');
  }

  // remove white space from end of string
  function rtrim(str: string) {
    if (!str) return str;
    return str.replace(/\s+$/g, '');
  }

  // callbacks for main thread
  const ipcHandleUpdateGenres = (data: any) =>
    window.electron.ipcRenderer.send('update-genre', data);

  const ipcHandleQuit = () => window.electron.ipcRenderer.send('quit-scan');

  const ipcHandleSave = () => window.electron.ipcRenderer.send('save-genres');

  const ipcHandleGenreKeep = (respectiveAlbum: any, selectedGenre: string, willKeep: boolean) =>
    window.electron.ipcRenderer.send('keep-genre', {
      album: respectiveAlbum,
      genre: selectedGenre,
      keep: willKeep
    });

  const ipcHandleIgnoreGenre = (selectedGenre: string, willIgnore: boolean) =>
    window.electron.ipcRenderer.send('ignore-genre', { genre: selectedGenre, ignore: willIgnore });

  const handleQuit = () => {
    setScanComplete(false);
    setSaveEnabled(false);
    setSaving(false);
    setScannedAlbums([]);
    ipcHandleQuit();
    onEnd();
  };

  const handleSave = useCallback(() => {
    console.log('scannedAlbums size', scannedAlbums.length);

    setSaving(true);
    ipcHandleSave();
  }, [scannedAlbums]);

  const handleUpdateAlbumGenres = useCallback(
    (albumId: number, genreToAdd: string, previousAlbums: any[]) => {
      for (let i = 0; i < previousAlbums.length; i++) {
        if (albumId === previousAlbums[i].id) {
          console.log('current album', previousAlbums[i]);
          const newGenres = [...previousAlbums[i].genres, genreToAdd];
          previousAlbums[i].genres = newGenres;
        }
      }
    },
    [albumBeingEditing]
  );

  const updateAlbums = useCallback(
    (newAlbum: any) => {
      // console.log('update albums');
      // console.log('scannedAlbums size', scannedAlbums.length);

      let genreArray = [];

      // console.log('album.genres', album.genres);
      if (newAlbum.genres) {
        genreArray = newAlbum.genres.split(genreSeparator);
        //  console.log('genreArray', genreArray);
      }

      console.log('newAlbum.title', newAlbum.title);
      //create id has for album
      const id = generateHash(newAlbum.title);
      // remove any whitespace from start of genre title
      const formattedArray = genreArray.map((item) => (item[0] === ' ' ? ltrim(item) : item));
      // currentAlbums.push();
      ipcHandleUpdateGenres({ album: id, genres: new Set(formattedArray) });
      if (!saveEnabled) {
        setSaveEnabled(true);
      }
      setScannedAlbums((prevAlbums: any[]) => {
        return [...prevAlbums, { id: id, title: newAlbum.title, genres: formattedArray }];
      });
    },
    [saveEnabled]
  );

  useEffect(() => {
    window.api.onScanComplete(() => {
      setScanComplete(true);
    });
  }, []);

  // const handleNewAlbums = useCallback(
  //   (newAlbum: any) => {
  //     console.log('newAlbum', newAlbum);
  //     console.log('scannedAlbums', scannedAlbums);
  //     const currentAlbums = [...scannedAlbums];
  //     updateAlbums(newAlbum, currentAlbums);
  //   },
  //   [scannedAlbums]
  // );

  useEffect(() => {
    //  console.log('useEffect');
    const receiveAlbum = window.api.onReceiveAlbum((newAlbum: any) => {
      updateAlbums(newAlbum);
      console.log('\n');
    });

    return receiveAlbum;
  }, [scannedAlbums]);

  useEffect(() => {
    window.api.onSaveComplete(() => {
      setSaving(false);
    });
  }, []);

  const renderGenres = useCallback(
    (genres: string[], albumID: number) => {
      return (
        <div
          className="genreRow"
          style={{
            display: 'flex',
            justifyContent: 'space-evenly',
            gap: '2.5rem',
            marginRight: 20
          }}
        >
          <div
            key={albumID + '_adder'}
            style={{ marginRight: albumBeingEditing === albumID ? '4.75rem' : '' }}
          >
            <GenreWidget
              adder={true}
              title={'+'}
              onEditGenre={(isEditing: boolean) => {
                setAlbumBeingEdited(isEditing ? albumID : -1);
              }}
              onAddGenre={(newGenre: string) => {
                console.log('new genre in render function:', newGenre);
                console.log('albumID:', albumID);
                handleUpdateAlbumGenres(albumID, newGenre, scannedAlbums);
              }}
            />
          </div>

          {genres.map((currGenre) => (
            <div key={currGenre} style={{}}>
              <GenreWidget
                title={ltrim(rtrim(currGenre))}
                onToggleIgnore={(genre, ignore) => {
                  ipcHandleIgnoreGenre(genre, ignore);
                }}
                onToggleKeep={(add: boolean) => {
                  ipcHandleGenreKeep(albumID, ltrim(rtrim(currGenre)), add);
                }}
              />
            </div>
          ))}
        </div>
      );
    },
    [albumBeingEditing, scannedAlbums]
  );

  const renderAlbums = useCallback(() => {
    return scannedAlbums.map(({ id, title, genres }) => (
      <div key={id} className="listRow" style={{}}>
        <div
          className="textTwo"
          key={id}
          style={{
            alignContent: 'center',
            display: 'table-cell',
            width: '250px',
            paddingRight: '10px',
            minWidth: '250px'
          }}
        >
          {title}
        </div>

        <div
          style={{
            display: 'table-cell',
            alignContent: 'center'
          }}
        >
          {renderGenres(genres, id)}
        </div>
      </div>
    ));
  }, [scannedAlbums, renderGenres]);

  return (
    <div className="scan">
      <div className="text">{scanComplete ? 'scan complete' : 'scanning...'}</div>

      <div className="container">
        {saving && (
          <div className="save-overlay">
            <div className="loader" />
            <div>saving </div>
          </div>
        )}
        <div className="box">
          <div
            style={{
              fontSize: '10px',
              textAlign: 'center',
              marginTop: '1em',
              width: '100%'
            }}
          >
            <div className="centre">
              {scanComplete && 'select genres to keep, or right click to permanently ignore'}
            </div>
            <div className="list" style={{ display: 'table' }}>
              {renderAlbums()}
            </div>
          </div>
        </div>
      </div>
      <div className="action">
        <button
          type="button"
          disabled={!saveEnabled || saving || !scanComplete}
          onClick={handleSave}
        >
          Save
        </button>
      </div>
      <div className="action">
        <a key={'endScan'} target="_blank" rel="noreferrer" onClick={handleQuit}>
          Back
        </a>
      </div>
    </div>
  );
}

export default AlbumsScreen;
