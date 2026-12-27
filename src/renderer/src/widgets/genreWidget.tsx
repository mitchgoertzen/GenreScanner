import React from 'react';
import { useCallback, useState } from 'react';

function GenreWidget(props: {
  adder?: boolean;
  title: string; // name of genre
  onAddGenre?: (value: string) => void;
  onEditGenre?: (result: boolean) => void;
  onToggleKeep?: (value: boolean) => void; // handle keep status on main thread
  onToggleIgnore?: (title: string, ignore: boolean) => void; // handle ignore status on main thread
}) {
  const {
    adder = false,
    title,
    onAddGenre = () => {},
    onEditGenre = () => {},
    onToggleIgnore = () => {},
    onToggleKeep = () => {}
  } = props;

  const [addingGenre, setAddingGenre] = useState(false);
  const [editingGenre, setEditingGenre] = useState(false);
  const [keep, setKeep] = useState(true); //status of genre being kept for album
  const [ignore, setIgnore] = useState(false); //status of genre being permanently ignored in future scanns

  function handleSubmitGenre(e) {
    e.preventDefault();
    const form = e.target;
    const formData = new FormData(form);
    const genre = formData.get('newGenre');
    console.log('new Genre:', genre);
    if (genre) {
      onAddGenre(genre.toString());
      setAddingGenre(false);
      onEditGenre(false);
    } else {
      console.log('no value entered');
    }
  }
  // toggle keep genre for corresponding album
  const handleClick = useCallback(
    (isActive: boolean) => {
      if (adder) {
        //open text input
        console.log('take text input');
        setAddingGenre(true);
        onEditGenre(true);
      } else {
        // if genre is ignored:
        if (ignore) {
          onToggleKeep(true); // execute parent callback
          setKeep(true); // add genre to album
          setIgnore(false); // remove ignore status
        } else {
          onToggleKeep(isActive); // execute parent callback with new keep status
          setKeep(isActive); // update state keep status
        }
      }
    },
    [keep, ignore]
  );

  // toggle add genre to ignore list
  const handleRightClick = useCallback(
    (title: string, isIgnored: boolean) => {
      // if album is currently being kept:
      if (!adder) {
        if (keep) {
          onToggleKeep(!isIgnored); // execute parent callback with reverse of ignore status
        }
        onToggleIgnore(title, isIgnored); // execute parent callback with new ignore status
        setIgnore(isIgnored); // update state ignore status
      }
    },
    [keep, ignore]
  );

  return (
    <div key={title} className="genre">
      <button
        className={ignore ? 'selectableDisabled' : keep ? 'selectableActive' : 'selectableInactive'}
        type="button"
        style={{
          width: addingGenre ? 200 : 100
        }}
        //style={{ backgroundColor: ignore ? ' #ac0000' : keep ? ' #008612' : ' #222222' }}
        onClick={() => {
          handleClick(!keep);
        }}
        onContextMenu={() => {
          handleRightClick(title, !ignore);
        }}
      >
        {adder ? (
          <div className="adder">
            {addingGenre ? (
              <div
                onBlurCapture={() => {
                  setAddingGenre(false);
                  onEditGenre(false);
                }}
              >
                <form onSubmit={handleSubmitGenre}>
                  <input className="editText" name="newGenre" />
                </form>
              </div>
            ) : (
              <div className="text">{title}</div>
            )}
          </div>
        ) : (
          <div className="selectableText">{title}</div>
        )}
      </button>
    </div>
  );
}

export default GenreWidget;
