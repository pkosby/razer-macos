import React from 'react';
import { ipcRenderer } from 'electron';
import Slider from '../components/Slider/Slider';
import { PREFERENCES, getDefaultPreferences } from '../../main/preferences';

export class ViewPreferences extends React.Component {

  constructor(props) {
    super(props);
    this.state = { ...getDefaultPreferences(), ...props.config.preferences };
  }

  update(values) {
    this.setState(values);
    ipcRenderer.send('update-preferences', values);
  }

  renderControl(item, isEnabled) {
    const value = this.state[item.key];
    if (item.type === 'boolean') {
      return <input id={item.key} type='checkbox' checked={value} disabled={!isEnabled}
                    onChange={(event) => this.update({ [item.key]: event.target.checked })} />;
    }
    return <Slider
      className='horizontal-slider'
      thumbClassName='slider-thumb'
      trackClassName='slider-track'
      min={item.min}
      max={item.max}
      step={item.step}
      value={value}
      onChange={(newValue) => this.update({ [item.key]: Number(newValue.toFixed(2)) })}
      renderThumb={(props) => <div {...props}></div>}
    />;
  }

  renderItem(item) {
    const isEnabled = !item.enabledBy || this.state[item.enabledBy];
    return (
      <div key={item.key} className={'preference ' + item.type + (isEnabled ? '' : ' disabled')}>
        <div className='preference-row'>
          <label htmlFor={item.key}>{item.label}</label>
          {this.renderControl(item, isEnabled)}
          {item.type === 'number' && <div className='preference-value'>{this.state[item.key]}{item.unit}</div>}
        </div>
        {item.help && <p>{item.help}</p>}
      </div>
    );
  }

  render() {
    return (
      <span className='no-select'>
        <div id='body'>
          {PREFERENCES.map(({ section, items }) => (
            <div key={section} className='settings-block'>
              <div className='settings-block-title'>{section}</div>
              {items.map(item => this.renderItem(item))}
            </div>
          ))}
          <div className='control preference-defaults'>
            <button onClick={() => this.update(getDefaultPreferences())}>Restore defaults</button>
          </div>
        </div>
      </span>
    );
  }
}
