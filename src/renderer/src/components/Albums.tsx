import { useEffect, useState, useCallback } from 'react';
import GenreWidget from '../widgets/genreWidget';
import generateHash from '../../../util/util';
import React from 'react';

// electron variables
declare global {
  interface Window {
    electron: any;
    api: any;
  }
}

function AlbumsScreen({ onEnd }) {
  const genreSeparator = '%';

  //###########################
  // state values
  //###########################
  const [scanComplete, setScanComplete] = useState<boolean>(false); // status of genre check for all albums
  const [saving, setSaving] = useState<boolean>(false); // saving genres to song files in progress
  const [scannedAlbums, setScannedAlbums] = useState<any>([]); // currently scanned albums
  const [addingGenre, setAddingGenre] = useState<number>(-1); // new genre is being added to an album
  const [editingGenre, setEditingGenre] = useState<number>(-1); // new genre is being added to an album

  //###########################
  // callbacks for main thread
  //###########################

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

  //###########################
  // local functions
  //###########################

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

  const handleQuit = () => {
    setScanComplete(false);
    setSaving(false);
    setScannedAlbums([]);
    ipcHandleQuit();
    onEnd();
  };

  const handleSave = useCallback(() => {
    setSaving(true);
    ipcHandleSave();
  }, [scannedAlbums]);

  const handleUpdateAlbumGenres = useCallback(
    (albumId: number, genreToAdd: string, previousAlbums: any[]) => {
      for (let i = 0; i < previousAlbums.length; i++) {
        if (albumId === previousAlbums[i].id) {
          const newGenres = [...previousAlbums[i].genres, genreToAdd];
          previousAlbums[i].genres = newGenres;
        }
      }
    },
    [addingGenre]
  );

  // when new album is scanned, add to album local data to trigger re-render of album list
  const updateAlbums = useCallback((newAlbum: any) => {
    let genreArray = [];

    //split genre string 'genre 1%genre 2%genre3%etc...' into array
    if (newAlbum.genres) {
      genreArray = newAlbum.genres.split(genreSeparator);
    }

    //create id hash for album
    const id = generateHash(newAlbum.title);

    // remove any whitespace from start of genre title
    const formattedArray = genreArray.map((item) => (item[0] === ' ' ? ltrim(item) : item));

    const genreSet = new Set([...formattedArray]);

    //add new genres to genreMap in main thread
    ipcHandleUpdateGenres({ album: id, genres: genreSet });

    //updating scanned albums to include new album
    setScannedAlbums((prevAlbums: any[]) => {
      return [
        ...prevAlbums,
        {
          id: id,
          title: newAlbum.title,
          genres: Array.from(genreSet),
          album_art: newAlbum.album_art
        }
      ];
    });
  }, []);

  //###########################
  // listeners
  //###########################

  // listening for save completed call from api
  useEffect(() => {
    window.api.onSaveComplete(() => {
      setSaving(false);
    });
  }, []);

  // listening for scan completed call from api
  useEffect(() => {
    window.api.onScanComplete(() => {
      setScanComplete(true);
    });
  }, []);

  // listening for new album scanned call from api
  useEffect(() => {
    const receiveAlbum = window.api.onReceiveAlbum((newAlbum: any) => {
      updateAlbums(newAlbum);
    });
    return receiveAlbum;
  }, [scannedAlbums]);

  //###########################
  //render functions
  //###########################

  // rendering 'buttons' for all genres of each album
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
            style={{ marginRight: addingGenre === albumID ? '4.75rem' : '' }}
          >
            <GenreWidget
              adder={true}
              title={'+'}
              onEditGenre={(isEditing: boolean) => {
                setAddingGenre(isEditing ? albumID : -1);
              }}
              onAddGenre={(newGenre: string) => {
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
    [addingGenre, scannedAlbums]
  );

  // rendering row to display each scanned album
  const renderAlbums = useCallback(() => {
    return scannedAlbums.map(({ id, title, genres, album_art }) => (
      <div key={id} className="listRow" style={{}}>
        <div
          className="textTwo"
          key={id}
          style={{
            alignContent: 'center',
            display: 'table-cell',
            width: '250px',
            paddingRight: 10,
            paddingLeft: 10,
            minWidth: '250px'
          }}
        >
          <div
            style={{
              flexDirection: 'row',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}
          >
            <div className="album_art">
              {album_art === '' ? (
                <div style={{ width: 60 }} />
              ) : (
                <img style={{ width: 60 }} src={album_art} alt="Loaded from web" />
              )}
            </div>
            <div
              className="centre"
              style={{
                paddingLeft: 10
              }}
            >
              {title}
            </div>
          </div>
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

      <div className="container" style={{ marginBottom: 10 }}>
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
            <div className="list" style={{ display: 'table', paddingRight: '1.25rem' }}>
              {renderAlbums()}
            </div>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            alignContent: 'center',
            justifyContent: 'center',
            height: 20
          }}
        >
          {addingGenre !== -1 && <div> [press enter to add new genre]</div>}
        </div>
      </div>

      <div className="action">
        {/* save button will only be enabled if all folders have been scanned */}
        <button type="button" disabled={saving || !scanComplete} onClick={handleSave}>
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
