// Optional control/debug D-Bus interface.  It is also the bridge external
// scripts use to ask the extension to perform window operations.

import Gio from 'gi://Gio';

const BUS_NAME = 'org.gnome.Shell.ToggleHub';
const OBJECT_PATH = '/org/gnome/shell/extensions/ToggleHub';

const XML = `
<node>
  <interface name="org.gnome.Shell.ToggleHub">
    <method name="Toggle">
      <arg name="app" type="s" direction="in"/>
      <arg name="result" type="s" direction="out"/>
    </method>
    <method name="Show">
      <arg name="app" type="s" direction="in"/>
      <arg name="result" type="s" direction="out"/>
    </method>
    <method name="Hide">
      <arg name="app" type="s" direction="in"/>
      <arg name="result" type="s" direction="out"/>
    </method>
    <method name="Status">
      <arg name="json" type="s" direction="out"/>
    </method>
    <method name="List">
      <arg name="json" type="s" direction="out"/>
    </method>
  </interface>
</node>`;

export class ControlService {
    constructor(controller, profiles) {
        this._controller = controller;
        this._profiles = profiles;
        this._dbus = null;
        this._nameId = 0;
    }

    update(controller, profiles) {
        this._controller = controller;
        this._profiles = profiles;
    }

    enable() {
        this._dbus = Gio.DBusExportedObject.wrapJSObject(XML, this);
        this._dbus.export(Gio.DBus.session, OBJECT_PATH);
        this._nameId = Gio.DBus.session.own_name(
            BUS_NAME,
            Gio.BusNameOwnerFlags.REPLACE,
            null,
            null);
    }

    destroy() {
        if (this._nameId) {
            Gio.DBus.session.unown_name(this._nameId);
            this._nameId = 0;
        }
        if (this._dbus) {
            this._dbus.unexport();
            this._dbus = null;
        }
        this._controller = null;
        this._profiles = [];
    }

    _profile(id) {
        return this._profiles.find(profile => profile.id === id) ?? null;
    }

    Toggle(id) {
        const profile = this._profile(id);
        return profile ? this._controller.toggle(profile) : `unknown-app:${id}`;
    }

    Show(id) {
        const profile = this._profile(id);
        return profile ? this._controller.show(profile) : `unknown-app:${id}`;
    }

    Hide(id) {
        const profile = this._profile(id);
        return profile ? this._controller.hide(profile) : `unknown-app:${id}`;
    }

    Status() {
        return JSON.stringify(this._controller.status());
    }

    List() {
        return JSON.stringify(this._profiles.map(profile => ({
            id: profile.id,
            label: profile.label,
        })));
    }
}
